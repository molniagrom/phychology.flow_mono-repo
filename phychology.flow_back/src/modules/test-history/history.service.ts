import type {Pool,PoolClient} from 'pg'
import {clientIdentityRepository} from '../client-identity/client-identity.repository.js'
import {resultQueries} from '../test-attempts/result.repository.js'
import {resultSnapshot} from '../test-attempts/result.schemas.js'
import {runAttemptTransaction} from '../test-attempts/attempt.repository.js'
import {isSessionToken,hashSessionToken} from '../auth/session.js'
import type {AssignmentPage} from '../test-assignments/assignment.schemas.js'
import {manualHistoryService} from './manual-history.service.js'
import type {HistoricalCreate} from './manual-history.schemas.js'
import {historyQueries,type TrendSelection} from './history.repository.js'

export class HistoryError extends Error{
  constructor(public readonly code:'NOT_FOUND'|'UNAUTHENTICATED'|'SESSION_CHANGED'){super(code)}
}
export function historyService(db:PoolClient){
  const queries=historyQueries(db),identity=clientIdentityRepository(db),results=resultQueries(db),manual=manualHistoryService(db)
  async function list(scope:Parameters<typeof queries.page>[0],page:AssignmentPage){
    const data=await queries.page(scope,page)
    if(!data.allowed)throw new HistoryError('NOT_FOUND')
    const items=data.items.map(({kind,visibility,released,snapshot,eventAt,...row})=>{
      const common={source:row.source,recordId:row.recordId,date:row.date,protocol:row.protocol,stage:row.stage,test:row.test}
      const base=row.source==='MANUAL_HISTORY'?{...common,source:'MANUAL_HISTORY' as const,enteredAt:new Date(row.enteredAt!).toISOString()}:
        {...common,source:'BUILT_IN' as const,attemptId:row.attemptId!,assignmentId:row.assignmentId!,occurrenceId:row.occurrenceId!,slotNo:row.slotNo!,mode:row.mode!,submittedAt:new Date(row.submittedAt!).toISOString()}
      if(kind==='UNSCORED')return {...base,result:{status:'UNSCORED' as const}}
      const decoded=resultSnapshot.safeParse(snapshot)
      if(!decoded.success||visibility==='FULL')throw new HistoryError('NOT_FOUND')
      return {...base,result:{status:'SCORED' as const,scales:decoded.data.scales,...('owner' in scope?{visibility,released}:{})}}
    })
    return {items,page:page.page,limit:page.limit,total:data.total}
  }
  async function trend(scope:Parameters<typeof queries.trend>[0],selection:TrendSelection){
    const data=await queries.trend(scope,selection)
    if(!data.allowed||!data.total||!data.items.length)throw new HistoryError('NOT_FOUND')
    const test=data.items[0].test
    let aggregation:'SUM'|'PERCENT'|undefined
    const items=data.items.map(row=>{
      // Decode the complete persisted snapshot; a malformed privileged import
      // must not expose extra fields or manufacture a point from a partial object.
      const decoded=resultSnapshot.safeParse(row.snapshot)
      const scale=decoded.success?decoded.data.scales.find(item=>item.scaleId===selection.scaleId):undefined
      if(!scale||row.test.versionId!==selection.versionId||(aggregation&&aggregation!==scale.aggregation))throw new HistoryError('NOT_FOUND')
      aggregation=scale.aggregation
      const common={recordId:row.recordId,date:row.date,status:scale.status,value:scale.value}
      return row.source==='MANUAL_HISTORY'?{...common,source:'MANUAL_HISTORY' as const,enteredAt:new Date(row.enteredAt!).toISOString()}:{...common,source:'BUILT_IN' as const,attemptId:row.attemptId!,submittedAt:new Date(row.submittedAt!).toISOString()}
    })
    if(!aggregation)throw new HistoryError('NOT_FOUND')
    return {test,scale:{scaleId:selection.scaleId,aggregation},items,total:data.total,limit:selection.limit,truncated:data.total>items.length}
  }
  async function psychScope(token:unknown,owner:string,cardId:string){
    if(!isSessionToken(token)||!await results.psychSessionActive(owner,hashSessionToken(token)))throw new HistoryError('UNAUTHENTICATED')
    return {owner,cardId}
  }
  async function clientScope(token:unknown,expected:string|undefined,membershipId:string){
    const actor=await identity.authorizeAssignmentAccess(token,expected)
    if('failure' in actor)throw new HistoryError(actor.failure==='UNAUTHENTICATED'?'UNAUTHENTICATED':'SESSION_CHANGED')
    return {clientId:actor.id,membershipId}
  }
  return {
    async psych(token:unknown,owner:string,cardId:string,page:AssignmentPage){return list(await psychScope(token,owner,cardId),page)},
    async client(token:unknown,expected:string|undefined,membershipId:string,page:AssignmentPage){return list(await clientScope(token,expected,membershipId),page)},
    async psychTrend(token:unknown,owner:string,cardId:string,selection:TrendSelection){return trend(await psychScope(token,owner,cardId),selection)},
    async clientTrend(token:unknown,expected:string|undefined,membershipId:string,selection:TrendSelection){return trend(await clientScope(token,expected,membershipId),selection)},
    async manualVersions(token:unknown,owner:string,cardId:string,page:AssignmentPage,kind:'test'|'protocol'){await psychScope(token,owner,cardId);return manual.versions(owner,cardId,page,kind)},
    async manualFields(token:unknown,owner:string,cardId:string,versionId:string){await psychScope(token,owner,cardId);return manual.fields(owner,cardId,versionId)},
    async createManual(token:unknown,owner:string,cardId:string,input:HistoricalCreate){await psychScope(token,owner,cardId);return manual.create(owner,cardId,input)},
    async releaseManual(token:unknown,owner:string,cardId:string,id:string){await psychScope(token,owner,cardId);return manual.release(owner,cardId,id)}
  }
}
export type HistoryService=ReturnType<typeof historyService>
export function withHistoryTransaction<T>(pool:Pool,work:(service:HistoryService)=>Promise<T>):Promise<T>{
  return runAttemptTransaction(pool,db=>work(historyService(db)))
}