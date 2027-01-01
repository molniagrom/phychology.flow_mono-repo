import type {Pool,PoolClient} from 'pg'
import {clientIdentityRepository} from '../client-identity/client-identity.repository.js'
import {resultQueries} from '../test-attempts/result.repository.js'
import {resultSnapshot} from '../test-attempts/result.schemas.js'
import {runAttemptTransaction} from '../test-attempts/attempt.repository.js'
import {isSessionToken,hashSessionToken} from '../auth/session.js'
import type {AssignmentPage} from '../test-assignments/assignment.schemas.js'
import {canonicalValues,methodFields} from '../external-results/external.schemas.js'
import {manualHistoryService} from './manual-history.service.js'
import type {HistoricalCreate} from './manual-history.schemas.js'
import {externalHistoryService} from './external-history.service.js'
import type {ExternalHistoricalCreate} from './external-history.schemas.js'
import {importService} from './import.service.js'
import type {ImportRow,ImportConfirm} from './import.schemas.js'
import {historyQueries,type TrendSelection} from './history.repository.js'

export class HistoryError extends Error{
  constructor(public readonly code:'NOT_FOUND'|'UNAUTHENTICATED'|'SESSION_CHANGED'){super(code)}
}
export function historyService(db:PoolClient){
  const queries=historyQueries(db),identity=clientIdentityRepository(db),results=resultQueries(db),manual=manualHistoryService(db),external=externalHistoryService(db),imports=importService(db)
  function externalScales(fieldsRaw:unknown,valuesRaw:unknown){
    const parsed=methodFields.safeParse(fieldsRaw)
    if(!parsed.success)throw new HistoryError('NOT_FOUND')
    const values=canonicalValues(parsed.data,valuesRaw as Parameters<typeof canonicalValues>[1])
    if(!values)throw new HistoryError('NOT_FOUND')
    return values.map((v,index)=>({scaleId:v.fieldId,label:parsed.data[index].label,aggregation:'MANUAL' as const,status:v.value===null?'INCOMPLETE' as const:'COMPLETE' as const,value:v.value}))
  }
  async function list(scope:Parameters<typeof queries.page>[0],page:AssignmentPage){
    const data=await queries.page(scope,page)
    if(!data.allowed)throw new HistoryError('NOT_FOUND')
    const items=data.items.map(({kind,visibility,released,snapshot,eventAt,externalFields,authorRole,revision,entrySource,...row})=>{
      const common={source:row.source,recordId:row.recordId,date:row.date,protocol:row.protocol,stage:row.stage,test:row.test}
      if(row.source==='EXTERNAL_ASSIGNMENT')return {...common,source:'EXTERNAL_ASSIGNMENT' as const,assignmentId:row.assignmentId!,occurrenceId:row.occurrenceId!,...('owner' in scope?{slotNo:1}:{}),mode:'single' as const,enteredAt:new Date(row.enteredAt!).toISOString(),authorRole:authorRole!,revision:revision!,result:{status:'SCORED' as const,scales:externalScales(externalFields,snapshot)}}
      if(row.source==='EXTERNAL_HISTORY')return {...common,source:'EXTERNAL_HISTORY' as const,entrySource:entrySource!,enteredAt:new Date(row.enteredAt!).toISOString(),authorRole:'PSYCHOLOGIST' as const,result:{status:'SCORED' as const,scales:externalScales(externalFields,snapshot),...('owner' in scope?{visibility,released}:{})}}
      const base=row.source==='MANUAL_HISTORY'?{...common,source:'MANUAL_HISTORY' as const,entrySource:entrySource!,enteredAt:new Date(row.enteredAt!).toISOString()}:
        {...common,source:'BUILT_IN' as const,attemptId:row.attemptId!,assignmentId:row.assignmentId!,occurrenceId:row.occurrenceId!,...('owner' in scope?{slotNo:row.slotNo!}:{}),mode:row.mode!,submittedAt:new Date(row.submittedAt!).toISOString()}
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
    let aggregation:'SUM'|'PERCENT'|'MANUAL'|undefined,label:string|undefined
    const items=data.items.map(row=>{
      // Decode the complete persisted snapshot; a malformed privileged import
      // must not expose extra fields or manufacture a point from a partial object.
      if(row.source==='EXTERNAL_ASSIGNMENT'||row.source==='EXTERNAL_HISTORY'){
        const scale=externalScales(row.externalFields,row.snapshot).find(item=>item.scaleId===selection.scaleId)
        if(!scale||selection.methodKind!=='EXTERNAL'||row.test.versionId!==selection.versionId||(label&&label!==scale.label))throw new HistoryError('NOT_FOUND')
        aggregation='MANUAL';label=scale.label
        return {source:row.source,recordId:row.recordId,date:row.date,enteredAt:new Date(row.enteredAt!).toISOString(),status:scale.status,value:scale.value}
      }
      const decoded=resultSnapshot.safeParse(row.snapshot)
      const scale=decoded.success?decoded.data.scales.find(item=>item.scaleId===selection.scaleId):undefined
      if(!scale||row.test.versionId!==selection.versionId||(aggregation&&aggregation!==scale.aggregation))throw new HistoryError('NOT_FOUND')
      aggregation=scale.aggregation
      const common={recordId:row.recordId,date:row.date,status:scale.status,value:scale.value}
      return row.source==='MANUAL_HISTORY'?{...common,source:'MANUAL_HISTORY' as const,enteredAt:new Date(row.enteredAt!).toISOString()}:{...common,source:'BUILT_IN' as const,attemptId:row.attemptId!,submittedAt:new Date(row.submittedAt!).toISOString()}
    })
    if(!aggregation)throw new HistoryError('NOT_FOUND')
    return {test,scale:{scaleId:selection.scaleId,aggregation,...(label!==undefined?{label}:{})},items,total:data.total,limit:selection.limit,truncated:data.total>items.length}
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
    async releaseManual(token:unknown,owner:string,cardId:string,id:string){await psychScope(token,owner,cardId);return manual.release(owner,cardId,id)},
    async importAuthorize(token:unknown,owner:string,cardId:string){await psychScope(token,owner,cardId);return imports.authorize(owner,cardId)},
    async importTemplate(token:unknown,owner:string,cardId:string){await psychScope(token,owner,cardId);return imports.template(owner,cardId)},
    async importPreview(token:unknown,owner:string,cardId:string,rows:ImportRow[]){await psychScope(token,owner,cardId);return imports.preview(owner,cardId,rows)},
    async importConfirm(token:unknown,owner:string,cardId:string,input:ImportConfirm){await psychScope(token,owner,cardId);return imports.confirm(owner,cardId,input)},
    async externalVersions(token:unknown,owner:string,cardId:string,page:AssignmentPage){await psychScope(token,owner,cardId);return external.versions(owner,cardId,page)},
    async createExternalHistory(token:unknown,owner:string,cardId:string,input:ExternalHistoricalCreate){await psychScope(token,owner,cardId);return external.create(owner,cardId,input)},
    async releaseExternalHistory(token:unknown,owner:string,cardId:string,id:string){await psychScope(token,owner,cardId);return external.release(owner,cardId,id)}
  }
}
export type HistoryService=ReturnType<typeof historyService>
export function withHistoryTransaction<T>(pool:Pool,work:(service:HistoryService)=>Promise<T>):Promise<T>{
  return runAttemptTransaction(pool,db=>work(historyService(db)))
}