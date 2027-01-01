import {lockExternalUrl,externalUrlBlocked} from '../external-test-catalog/url-block.js'
import {createHash,randomUUID} from 'node:crypto'
import type {PoolClient} from 'pg'
import {z} from 'zod'
import {authorizePsychSession} from '../auth/psych-lock.service.js'
import {AuthError} from '../auth/auth.errors.js'
import {assignmentService,assignmentState,psychDto,AssignmentError} from '../test-assignments/assignment.service.js'
import {assignmentQueries,type AssignmentRow} from '../test-assignments/assignment.repository.js'
import {stageTransitionQueries,type StageTransitionRow} from './stage-transition.repository.js'
import {recommendationQueries} from './stage-recommendation.repository.js'
import {recommendationItem,type RecommendationItem,type RecommendationWrite,type PlanInput,type ConfirmationInput} from './stage-recommendation.schemas.js'
const missing=()=>new AuthError(404,'NOT_FOUND','Card, stage or test unavailable')
const invalid=()=>new AuthError(422,'VALIDATION_ERROR','Invalid selection')
const conflict=()=>new AuthError(409,'STAGE_TRANSITION_CONFLICT','Selection changed; refresh the preview')
const configConflict=()=>new AuthError(409,'RECOMMENDATIONS_CONFLICT','Recommendations changed')
const storedItems=z.array(recommendationItem).max(20)
const digest=(purpose:string,value:unknown)=>createHash('sha256').update(JSON.stringify([purpose,value])).digest('hex')
const transitionDto=(row:StageTransitionRow)=>({...row,changedAt:row.changedAt.toISOString()})
function active(row:AssignmentRow){
  if(row.finishedAt)return false
  if(row.kind==='EXTERNAL')return !!row.externalMethodVersionId&&!row.externalCompleted
  return assignmentState(row).nextOccurrenceId!==null
}
function sourceOf(input:PlanInput['items'][number]):RecommendationItem{
  const src=input.source
  if(src.kind==='BUILT_IN')return {kind:'BUILT_IN',versionId:src.versionId}
  if(!src.methodVersionId)throw invalid()
  return {kind:'EXTERNAL',methodVersionId:src.methodVersionId,title:src.title,url:src.url,sourceNote:src.sourceNote}
}
export function stageRecommendationService(db:PoolClient){
  const queries=recommendationQueries(db),stages=stageTransitionQueries(db),assignments=assignmentService(db),assignmentRows=assignmentQueries(db)
  async function describe(owner:string,items:RecommendationItem[]){
    const seen=new Set<string>()
    const data=[]
    for(const item of items){
      const logical=await queries.logical(owner,item);if(!logical)throw missing()
      const key=item.kind+':'+logical.logicalId;if(seen.has(key))throw invalid();seen.add(key)
      if(item.kind==='BUILT_IN'){
        if(logical.templateKind!=='SCORED'&&logical.templateKind!=='UNSCORED')throw missing()
        data.push({logicalId:logical.logicalId,item:{...item,title:logical.title,versionNumber:logical.versionNumber,templateKind:logical.templateKind}})
      }else data.push({logicalId:logical.logicalId,item:{...item,versionNumber:logical.versionNumber}})
    }
    return data
  }
  async function readConfig(owner:string,versionId:string,stageId:string){
    if(!await queries.stage(owner,versionId,stageId))throw missing()
    const cfg=await queries.config(owner,versionId,stageId),parsed=storedItems.safeParse(cfg.items)
    if(!parsed.success)throw invalid()
    const items=await Promise.all((await describe(owner,parsed.data)).map(async ({item})=>{
      if(item.kind==='EXTERNAL'&&await externalUrlBlocked(db,item.url)){const {url:_url,...rest}=item;return {...rest,linkStatus:'BLOCKED' as const}}
      return item
    }))
    return {revision:cfg.revision,items}
  }
  async function validate(owner:string,input:PlanInput['items'][number]){
    try{await assignments.validate(owner,input)}catch(e){if(e instanceof AssignmentError){if(e.code==='NOT_FOUND')throw missing();if(e.code==='EXTERNAL_URL_BLOCKED')throw new AuthError(409,'EXTERNAL_URL_BLOCKED','External URL blocked');throw invalid()}throw e}
  }
  async function prepare(owner:string,cardId:string,input:PlanInput){
    const card=await stages.card(owner,cardId,true);if(!card)throw missing()
    if(card.stageRevision!==input.expectedStageRevision||card.stageRevision>=2147483647)throw conflict()
    if(card.currentStageId===input.targetStageId)throw invalid()
    await queries.lockConfig(owner,card.protocolVersionId,input.targetStageId)
    const cfg=await readConfig(owner,card.protocolVersionId,input.targetStageId)
    if(cfg.revision!==input.expectedRecommendationsRevision)throw configConflict()
    for(const url of [...new Set(input.items.flatMap(item=>item.source.kind==='EXTERNAL'?[item.source.url]:[]))].sort())await lockExternalUrl(db,url)
    const ids=new Set<string>()
    for(const item of input.items){
      if(ids.has(item.clientRequestId))throw invalid();ids.add(item.clientRequestId)
      await validate(owner,item)
      if(await assignmentRows.findByRequest(owner,cardId,item.clientRequestId))throw conflict()
    }
    const logical=await describe(owner,input.items.map(sourceOf))
    const matches=await queries.lockMatches(owner,cardId,logical.filter(r=>r.item.kind==='BUILT_IN').map(r=>r.logicalId),logical.filter(r=>r.item.kind==='EXTERNAL').map(r=>r.logicalId))
    if(matches.length>200)throw conflict()
    const activeMatches:{match:typeof matches[number];row:AssignmentRow}[]=[]
    for(const match of matches){
      const row=await assignmentRows.findOwnedAssignment(owner,cardId,match.id)
      if(row&&active(row))activeMatches.push({match,row})
    }
    const items=input.items.map((item,index)=>{
      const found=logical[index]!
      const conflicts=activeMatches.filter(a=>a.match.kind===item.source.kind&&a.match.logicalId===found.logicalId).map(a=>({assignment:psychDto(a.row)}))
      return {clientRequestId:item.clientRequestId,logicalId:found.logicalId,conflicts}
    })
    const previewHash=digest('stage-transition-preview-v1',{owner,cardId,card,input,cfg,items,
      progress:activeMatches.map(a=>({assignmentId:a.row.id,series:assignmentState(a.row),externalCompleted:a.row.externalCompleted}))})
    return {card,previewHash,items}
  }
  // Explicit ordered, normalized schema projection: fields beyond plan do not
  // enter the hash, and neither persisted answers nor author keys are read.
  const planOnly=(input:PlanInput):PlanInput=>({expectedStageRevision:input.expectedStageRevision,targetStageId:input.targetStageId,
    expectedRecommendationsRevision:input.expectedRecommendationsRevision,items:input.items})
  return {
    async get(token:unknown,owner:string,versionId:string,stageId:string){
      await authorizePsychSession(db,token,owner)
      return readConfig(owner,versionId,stageId)
    },
    async put(token:unknown,owner:string,versionId:string,stageId:string,input:RecommendationWrite){
      await authorizePsychSession(db,token,owner)
      await queries.lockConfig(owner,versionId,stageId)
      if(!await queries.stage(owner,versionId,stageId))throw missing()
      const cfg=await queries.config(owner,versionId,stageId);if(cfg.revision!==input.expectedRevision||cfg.revision>=2147483647)throw configConflict()
      for(const url of [...new Set(input.items.flatMap(item=>item.kind==='EXTERNAL'?[item.url]:[]))].sort()){await lockExternalUrl(db,url);if(await externalUrlBlocked(db,url))throw new AuthError(409,'EXTERNAL_URL_BLOCKED','External URL blocked')}
      const resolved=await describe(owner,input.items)
      const revision=await queries.save(owner,versionId,stageId,cfg.revision+1,input.items)
      return {revision,items:resolved.map(r=>r.item)}
    },
    async previewPlan(token:unknown,owner:string,cardId:string,input:PlanInput){
      await authorizePsychSession(db,token,owner)
      const prepared=await prepare(owner,cardId,planOnly(input))
      return {previewHash:prepared.previewHash,items:prepared.items}
    },
    async confirmPlan(token:unknown,owner:string,cardId:string,input:ConfirmationInput){
      await authorizePsychSession(db,token,owner)
      const card=await stages.card(owner,cardId,true);if(!card)throw missing()
      const requestDigest=digest('stage-transition-confirm-v1',{owner,cardId,input})
      const existing=await stages.replay(owner,cardId,input.clientRequestId)
      if(existing){
        const saved=await queries.receipt(existing.id)
        if(!saved||saved.requestDigest!==requestDigest)throw conflict()
        const {requestDigest:_digest,...receipt}=saved
        return {created:false,transition:transitionDto(existing),...receipt}
      }
      const prepared=await prepare(owner,cardId,planOnly(input))
      if(prepared.previewHash!==input.previewHash||input.resolutions.length!==prepared.items.length)throw conflict()
      const actions=new Map(input.resolutions.map(r=>[r.itemRequestId,r]));if(actions.size!==prepared.items.length)throw conflict()
      for(const item of prepared.items){
        const action=actions.get(item.clientRequestId),conflicts=item.conflicts.map(c=>c.assignment.id)
        if(!action||conflicts.length>1||action.assignmentIds.length!==conflicts.length||action.assignmentIds.some((id,index)=>id!==conflicts[index]))throw conflict()
        if((conflicts.length===0)!==(action.action==='CREATE'))throw conflict()
      }
      const transition=await stages.insert(randomUUID(),owner,cardId,prepared.card,{clientRequestId:input.clientRequestId,expectedStageRevision:input.expectedStageRevision,targetStageId:input.targetStageId})
      if(!transition)throw new Error('Stage transition unavailable')
      const createdAssignmentIds:string[]=[],continuedAssignmentIds:string[]=[],finishedAssignmentIds:string[]=[]
      for(const item of input.items){
        const action=actions.get(item.clientRequestId)!
        if(action.action==='CONTINUE'){continuedAssignmentIds.push(action.assignmentIds[0]!);continue}
        if(action.action==='FINISH_AND_NEW'){
          const id=action.assignmentIds[0]!
          await queries.finish(transition.id,id);finishedAssignmentIds.push(id)
        }
        const assigned=await assignments.create(owner,cardId,item)
        if(!assigned.created)throw conflict()
        createdAssignmentIds.push(assigned.assignment.id)
      }
      await queries.insertReceipt(transition.id,requestDigest,createdAssignmentIds,continuedAssignmentIds,finishedAssignmentIds)
      return {created:true,transition:transitionDto(transition),createdAssignmentIds,continuedAssignmentIds,finishedAssignmentIds}
    }
  }
}
