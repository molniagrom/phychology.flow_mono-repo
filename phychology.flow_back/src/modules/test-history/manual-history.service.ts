import {randomUUID} from 'node:crypto'
import {isDeepStrictEqual} from 'node:util'
import type {PoolClient} from 'pg'
import {questionSchema,publicationContent} from '../test-templates/test-template.schemas.js'
import {z} from 'zod'
import {resultSnapshot} from '../test-attempts/result.schemas.js'
import {ScoringError} from '../therapy-domain/scoring.js'
import {historicalFields,historicalSnapshot} from './manual-history.domain.js'
import {manualHistoryQueries,type HistoricalRow} from './manual-history.repository.js'
import type {AssignmentPage} from '../test-assignments/assignment.schemas.js'
import type {HistoricalCreate} from './manual-history.schemas.js'
export class ManualHistoryError extends Error{
  constructor(public readonly code:'NOT_FOUND'|'VALIDATION_ERROR'|'HISTORY_CONFLICT'){super(code)}
}
function dto(row:HistoricalRow){
  const parsed=resultSnapshot.safeParse(row.snapshot)
  if(!parsed.success)throw new ManualHistoryError('NOT_FOUND')
  return {source:'MANUAL_HISTORY' as const,entrySource:'MANUAL' as const,recordId:row.id,date:row.date,enteredAt:row.enteredAt.toISOString(),
    protocol:row.protocol,stage:row.stage,test:row.test,result:{status:'SCORED' as const,scales:parsed.data.scales,visibility:row.visibility,released:row.released}}
}
export function manualHistoryService(db:PoolClient){
  const queries=manualHistoryQueries(db)
  async function card(owner:string,cardId:string,lock=false){
    if(!await queries.ownedCard(owner,cardId,lock))throw new ManualHistoryError('NOT_FOUND')
  }
  async function fields(owner:string,versionId:string){
    const version=await queries.version(owner,versionId)
    if(!version)throw new ManualHistoryError('NOT_FOUND')
    const parsed=z.array(questionSchema).min(1).max(60).safeParse(version.questions)
    const content=parsed.success?publicationContent({title:version.test.title,author:'',instructions:'',questions:parsed.data}):null
    if(!content)throw new ManualHistoryError('NOT_FOUND')
    try{return {test:version.test,scales:historicalFields(versionId,version.plan,content.questions)}}
    catch(error){if(error instanceof ScoringError)throw new ManualHistoryError('NOT_FOUND');throw error}
  }
  return {
    async versions(owner:string,cardId:string,page:AssignmentPage,kind:'test'|'protocol'){await card(owner,cardId,true);return queries.versions(owner,page,kind)},
    async fields(owner:string,cardId:string,versionId:string){await card(owner,cardId);return fields(owner,versionId)},
    async create(owner:string,cardId:string,input:HistoricalCreate){
      await card(owner,cardId,true)
      const existing=await queries.byRequest(owner,cardId,input.clientRequestId)
      if(existing&&(existing.date!==input.date||existing.timeZone!==input.timeZone||existing.test.versionId!==input.testVersionId||
          existing.protocol.versionId!==input.protocolVersionId||existing.stage.id!==input.stageId||existing.visibility!==input.visibility))throw new ManualHistoryError('HISTORY_CONFLICT')
      const definition=await fields(owner,input.testVersionId)
      const snapshot=historicalSnapshot(definition.scales,input.scales)
      if(!snapshot)throw new ManualHistoryError(existing?'HISTORY_CONFLICT':'VALIDATION_ERROR')
      if(existing){
        const previous=resultSnapshot.safeParse(existing.snapshot)
        if(!previous.success)throw new ManualHistoryError('NOT_FOUND')
        if(!isDeepStrictEqual(previous.data,snapshot))throw new ManualHistoryError('HISTORY_CONFLICT')
        return {created:false,record:dto(existing)}
      }
      const today=await queries.today(input.timeZone)
      if(!today||input.date>today)throw new ManualHistoryError('VALIDATION_ERROR')
      if(!await queries.stage(owner,input.protocolVersionId,input.stageId))throw new ManualHistoryError('NOT_FOUND')
      const id=randomUUID()
      await queries.insert(id,owner,cardId,input,snapshot)
      const row=await queries.byId(owner,cardId,id)
      if(!row)throw new Error('Historical result insert unavailable')
      return {created:true,record:dto(row)}
    },
    async release(owner:string,cardId:string,id:string){
      await card(owner,cardId,true)
      const row=await queries.byId(owner,cardId,id)
      if(!row||row.visibility!=='OWNER_ONLY'||!resultSnapshot.safeParse(row.snapshot).success)throw new ManualHistoryError('NOT_FOUND')
      if(!row.released)await queries.release(owner,id)
      return {released:true as const}
    },
  }
}