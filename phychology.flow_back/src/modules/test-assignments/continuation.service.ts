import {createHash,randomUUID} from 'node:crypto'
import type {PoolClient} from 'pg'
import {stageTransitionQueries,type CardStageState} from '../client-cards/stage-transition.repository.js'
import {recommendationQueries} from '../client-cards/stage-recommendation.repository.js'
import {storedSchedule} from '../therapy-domain/series-row.js'
import {seriesState} from '../therapy-domain/series-state.js'
import {regularOccurrenceWindow} from '../therapy-domain/series-schedule.js'
import {assignmentQueries,type AssignmentRow} from './assignment.repository.js'
import {AssignmentError} from './assignment.errors.js'
import {continuationConfirm,continuationPreview,type AssignmentInput,type ContinuationInput,type ContinuationConfirmation} from './assignment.schemas.js'
import {continuationQueries,type Receipt} from './continuation.repository.js'

const digest=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
const conflict=()=>new AssignmentError('ASSIGNMENT_CONFLICT')
const invalid=()=>new AssignmentError('VALIDATION_ERROR')
const state=(row:AssignmentRow)=>seriesState(storedSchedule(row),row.today,row.occurrences,row)

function previewWindow(row:AssignmentRow,input:ContinuationInput){
  if(input.kind==='NEW'){
    return {total:input.schedule.total,next:regularOccurrenceWindow(input.schedule,1)}
  }
  const schedule=storedSchedule(row),total=row.total+input.additionalSlots
  if(schedule.mode==='single'||total>60)throw invalid()
  const extended={...schedule,total}
  const completedOn=row.occurrences.find(item=>item.slotNo===row.total)?.completedOn
  if(extended.mode==='calendar')regularOccurrenceWindow(extended,total)
  return {total,next:regularOccurrenceWindow(extended,row.total+1,completedOn??undefined)}
}

export function continuationService(db:PoolClient,validate:(owner:string,input:AssignmentInput)=>Promise<void>){
  const queries=continuationQueries(db),assignments=assignmentQueries(db)
  async function lockCard(owner:string,cardId:string){
    const card=await stageTransitionQueries(db).card(owner,cardId,true)
    if(!card)throw new AssignmentError('NOT_FOUND')
    return card
  }
  async function prepare(owner:string,cardId:string,card:CardStageState,id:string,input:ContinuationInput){
    if(!await assignments.lockOwnedAssignment(owner,cardId,id))throw new AssignmentError('NOT_FOUND')
    const row=await assignments.findOwnedAssignment(owner,cardId,id)
    if(!row)throw new AssignmentError('NOT_FOUND')
    if(row.kind!=='BUILT_IN'||row.mode==='single'||!row.versionId||row.finishedAt||
      row.total!==input.expectedTotal||state(row).completed!==row.total)throw conflict()
    const [info]=await queries.info(owner,cardId,[id])
    if(!info||info.continuationUsed)throw conflict()
    // Match the stage-transition policy across all versions of this template.
    const matches=await recommendationQueries(db).lockMatches(owner,cardId,[info.templateId],[])
    if(matches.length>200)throw conflict()
    for(const match of matches){
      const other=await assignments.findOwnedAssignment(owner,cardId,match.id)
      if(!other||state(other).nextOccurrenceId!==null)throw conflict()
    }
    const fresh=input.kind==='NEW'?{schedule:input.schedule,
      source:{kind:'BUILT_IN' as const,versionId:row.versionId,resultVisibility:input.resultVisibility}}:null
    if(fresh)await validate(owner,{...fresh,clientRequestId:id})
    let computed
    try{computed=previewWindow(row,input)}catch(error){
      if(error instanceof RangeError)throw invalid()
      throw error
    }
    const {total,next}=computed
    if(!next)throw conflict()
    const today=fresh?await queries.today(fresh.schedule.timeZone):row.today
    if((fresh||row.mode==='calendar')&&next.plannedDate<today)throw conflict()
    const dates={previousTotal:row.total,total,nextPlannedDate:next.plannedDate,nextOpensOn:next.opensOn}
    const previewHash=digest(['continuation-v1',owner,cardId,card,id,row.versionId,row.today,today,continuationPreview.parse(input),dates])
    return {fresh,preview:{previewHash,...dates}}
  }
  return {
    async previewContinuation(owner:string,cardId:string,id:string,input:ContinuationInput){
      return (await prepare(owner,cardId,await lockCard(owner,cardId),id,input)).preview
    },
    async confirmContinuation(owner:string,cardId:string,id:string,input:ContinuationConfirmation){
      const {clientRequestId,previewHash,...plan}=input
      const card=await lockCard(owner,cardId)
      const inputHash=digest(['confirm-continuation-v1',id,continuationConfirm.parse(input)])
      const saved=await queries.replay(owner,cardId,clientRequestId)
      if(saved){
        const {inputHash:previous,...receipt}=saved
        if(previous!==inputHash||receipt.sourceAssignmentId!==id)throw conflict()
        return {created:false,receipt}
      }
      const {fresh,preview}=await prepare(owner,cardId,card,id,plan)
      if(preview.previewHash!==previewHash)throw conflict()
      const assignmentId=fresh?randomUUID():id
      if(fresh){
        if(await assignments.findByRequest(owner,cardId,clientRequestId))throw conflict()
        await assignments.insert(assignmentId,owner,cardId,
          {protocol_version_id:card.protocolVersionId,stage_id:card.currentStageId},{clientRequestId,...fresh})
      }
      const receipt:Receipt={sourceAssignmentId:id,assignmentId,kind:plan.kind,previousTotal:preview.previousTotal,total:preview.total}
      await queries.insert(owner,cardId,clientRequestId,previewHash,inputHash,receipt)
      return {created:true,receipt}
    },
  }
}
