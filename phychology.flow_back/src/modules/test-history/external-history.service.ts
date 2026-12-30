import {randomUUID} from 'node:crypto'
import {isDeepStrictEqual} from 'node:util'
import type {PoolClient} from 'pg'
import type {AssignmentPage} from '../test-assignments/assignment.schemas.js'
import {externalQueries} from '../external-results/external.repository.js'
import {canonicalValues,methodFields,type MethodField} from '../external-results/external.schemas.js'
import {manualHistoryQueries} from './manual-history.repository.js'
import {ManualHistoryError} from './manual-history.service.js'
import {externalHistoryQueries} from './external-history.repository.js'
import type {ExternalHistoricalCreate} from './external-history.schemas.js'
export function externalHistoryService(db:PoolClient){
  const queries=externalHistoryQueries(db),common=manualHistoryQueries(db),methods=externalQueries(db)
  async function card(owner:string,cardId:string){
    if(!await common.ownedCard(owner,cardId,true))throw new ManualHistoryError('NOT_FOUND')
  }
  async function definition(owner:string,versionId:string){
    const row=await methods.method(owner,versionId)
    const fields=methodFields.safeParse(row?.fields)
    if(!row||!fields.success)throw new ManualHistoryError('NOT_FOUND')
    return fields.data
  }
  function dto(row:NonNullable<Awaited<ReturnType<typeof queries.byId>>>,fields:MethodField[]){
    const values=canonicalValues(fields,row.values)
    if(!values)throw new ManualHistoryError('NOT_FOUND')
    return {source:'EXTERNAL_HISTORY' as const,entrySource:'MANUAL' as const,recordId:row.id,date:row.date,enteredAt:row.enteredAt.toISOString(),authorRole:'PSYCHOLOGIST' as const,
      protocol:row.protocol,stage:row.stage,test:row.test,result:{status:'SCORED' as const,
        scales:values.map((item,index)=>({scaleId:item.fieldId,label:fields[index].label,aggregation:'MANUAL' as const,status:item.value===null?'INCOMPLETE' as const:'COMPLETE' as const,value:item.value})),
        visibility:row.visibility,released:row.released}}
  }
  return {
    async versions(owner:string,cardId:string,page:AssignmentPage){
      await card(owner,cardId)
      const result=await queries.versions(owner,page)
      return {...result,items:result.items.map(item=>{
        const fields=methodFields.safeParse(item.fields)
        if(!fields.success)throw new ManualHistoryError('NOT_FOUND')
        return {...item,fields:fields.data}
      })}
    },
    async create(owner:string,cardId:string,input:ExternalHistoricalCreate){
      await card(owner,cardId)
      const existing=await queries.byRequest(owner,cardId,input.clientRequestId)
      if(existing&&(existing.date!==input.date||existing.timeZone!==input.timeZone||existing.test.versionId!==input.methodVersionId||
        existing.protocol.versionId!==input.protocolVersionId||existing.stage.id!==input.stageId||existing.visibility!==input.visibility))throw new ManualHistoryError('HISTORY_CONFLICT')
      const fields=await definition(owner,input.methodVersionId),values=canonicalValues(fields,input.values)
      if(!values)throw new ManualHistoryError(existing?'HISTORY_CONFLICT':'VALIDATION_ERROR')
      if(existing){
        const prior=canonicalValues(fields,existing.values)
        if(!prior)throw new ManualHistoryError('NOT_FOUND')
        if(!isDeepStrictEqual(prior,values))throw new ManualHistoryError('HISTORY_CONFLICT')
        return {created:false,record:dto(existing,fields)}
      }
      const today=await common.today(input.timeZone)
      if(!today||input.date>today)throw new ManualHistoryError('VALIDATION_ERROR')
      if(!await common.stage(owner,input.protocolVersionId,input.stageId))throw new ManualHistoryError('NOT_FOUND')
      const id=randomUUID()
      await queries.insert(id,owner,cardId,input,values)
      const row=await queries.byId(owner,cardId,id)
      if(!row)throw new Error('External historical result insert unavailable')
      return {created:true,record:dto(row,fields)}
    },
    async release(owner:string,cardId:string,id:string){
      await card(owner,cardId)
      const row=await queries.byId(owner,cardId,id)
      if(!row||row.visibility!=='OWNER_ONLY')throw new ManualHistoryError('NOT_FOUND')
      const fields=await definition(owner,row.test.versionId)
      if(!canonicalValues(fields,row.values))throw new ManualHistoryError('NOT_FOUND')
      if(!row.released)await queries.release(owner,id)
      return {released:true as const}
    },
  }
}
