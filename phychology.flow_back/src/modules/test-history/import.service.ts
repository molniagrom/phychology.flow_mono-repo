import type {PoolClient} from 'pg'
import {createHash,randomUUID} from 'node:crypto'
import {assignmentId} from '../test-assignments/assignment.schemas.js'
import {manualHistoryQueries} from './manual-history.repository.js'
import {ManualHistoryError,manualHistoryService} from './manual-history.service.js'
import {externalHistoryService} from './external-history.service.js'
import {externalQueries} from '../external-results/external.repository.js'
import {methodFields} from '../external-results/external.schemas.js'
import {civilDate,canonicalZone} from './manual-history.schemas.js'
import {importQueries,type DuplicateKey} from './import.repository.js'
import type {ImportRow,ImportConfirm} from './import.schemas.js'
import {importConfirmQueries,type ImportedRecord} from './import-confirm.repository.js'
type ErrorCode='INVALID_VALUE'|'NOT_FOUND'|'OUT_OF_RANGE'|'EXTRA_SCORE'
type Field={fieldId:string;label:string;min:string;max:string}
type Warning={code:'POSSIBLE_DUPLICATE';scope:'WORKBOOK'|'HISTORY'}
type Normalized=DuplicateKey&{timeZone:string;visibility:'OWNER_ONLY'|'CLIENT_VISIBLE';values:{fieldId:string;value:string|null}[]}
export class ImportConfirmError extends Error{
  constructor(public readonly code:'IMPORT_BATCH_CONFLICT'|'IMPORT_PREVIEW_CHANGED'|'IMPORT_DUPLICATE_ACK_REQUIRED'){super(code)}
}
function digest(purpose:string,owner:string,cardId:string,payload:unknown){
  return createHash('sha256').update(JSON.stringify([purpose,owner,cardId,payload])).digest('hex')
}
function canonicalRows(rows:ImportRow[]){
  return [...rows].sort((a,b)=>a.rowNumber-b.rowNumber).map(r=>({
    rowNumber:r.rowNumber,source:r.source,versionId:r.versionId,protocolVersionId:r.protocolVersionId,stageId:r.stageId,date:r.date,
    timeZone:r.timeZone,visibility:r.visibility,scores:Array.from({length:10},(_,i)=>r.scores[i]??null)
  }))
}
type PreviewRow={rowNumber:number;input:Omit<ImportRow,'rowNumber'>;normalized:Normalized|null;errors:{field:string;code:ErrorCode}[];warnings:Warning[]}
function decimal(raw:string):string|null{
  // Decimal cells support integers or <=2 fractional digits; never round or exponentiate.
  if(!/^-?(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/.test(raw))return null
  const [whole,fraction='']=raw.split('.')
  const value=whole+'.'+fraction.padEnd(2,'0')
  return value==='-0.00'?'0.00':value
}
const cents=(value:string)=>BigInt(value.replace('.',''))
export function importService(db:PoolClient){
  const common=manualHistoryQueries(db),queries=importQueries(db),manual=manualHistoryService(db),external=externalHistoryService(db),methods=externalQueries(db),batches=importConfirmQueries(db)
  async function card(owner:string,cardId:string){
    if(!await common.ownedCard(owner,cardId,false))throw new ManualHistoryError('NOT_FOUND')
  }
  async function fields(owner:string,cardId:string,source:'BUILT_IN'|'EXTERNAL',versionId:string):Promise<Field[]|null>{
    if(source==='BUILT_IN'){
      try{return (await manual.fields(owner,cardId,versionId)).scales.map(field=>({fieldId:field.scaleId,label:field.aggregation,min:field.min,max:field.max}))}
      catch(error){if(error instanceof ManualHistoryError&&error.code==='NOT_FOUND')return null;throw error}
    }
    const method=await methods.method(owner,versionId),parsed=methodFields.safeParse(method?.fields)
    return parsed.success?parsed.data.map(field=>({fieldId:field.id,label:field.label,min:field.min,max:field.max})):null
  }
  const api={
    async authorize(owner:string,cardId:string){await card(owner,cardId)},
    async template(owner:string,cardId:string){
      await card(owner,cardId)
      const page={page:1,limit:50}
      const tests=await manual.versions(owner,cardId,page,'test'),protocols=await manual.versions(owner,cardId,page,'protocol'),externalVersions=await external.versions(owner,cardId,page)
      const reference:string[][]=[['kind','versionId','title','versionNumber','position','fieldId / stageId','label','min','max']]
      for(const item of tests.items){
        const definition=await fields(owner,cardId,'BUILT_IN',item.versionId)
        definition?.forEach((f,index)=>reference.push(['BUILT_IN',item.versionId,item.title,String(item.versionNumber),String(index+1),f.fieldId,f.label,f.min,f.max]))
      }
      for(const item of externalVersions.items)item.fields.forEach((f,index)=>reference.push(['EXTERNAL',item.versionId,item.title,String(item.versionNumber),String(index+1),f.id,f.label,f.min,f.max]))
      for(const item of protocols.items){
        const stages=await queries.stages(owner,item.versionId)
        stages.forEach((stage,index)=>reference.push(['PROTOCOL',item.versionId,item.title,String(item.versionNumber),String(index+1),stage.id,stage.title,'','']))
      }
      reference.push(['Reference sheet includes first 50 accessible versions of each type; select further exact IDs in the app.'])
      reference.push(['Coverage: built-in '+tests.items.length+'/'+tests.total+', external '+externalVersions.items.length+'/'+externalVersions.total+', protocols '+protocols.items.length+'/'+protocols.total])
      reference.push(['Results only: use source BUILT_IN or EXTERNAL; exact versionId/protocolVersionId/stageId; ISO date as text YYYY-MM-DD; IANA timezone; OWNER_ONLY or CLIENT_VISIBLE.'])
      reference.push(['score1..score10 follow field position. Blank means missing; zero is a value. Do not use formulas.'])
      return reference
    },
    async preview(owner:string,cardId:string,rows:ImportRow[]){
      await card(owner,cardId)
      const result:PreviewRow[]=[]
      const definitions=new Map<string,Field[]|null>(),days=new Map<string,string|undefined>()
      for(const {rowNumber,...rawInput} of canonicalRows(rows)){
        const input={...rawInput,scores:Array.from({length:10},(_,i)=>rawInput.scores[i]??null)}
        const errors:PreviewRow['errors']=[],warnings:Warning[]=[]
        const error=(field:string,code:ErrorCode)=>errors.push({field,code})
        const source=input.source==='BUILT_IN'||input.source==='EXTERNAL'?input.source:null
        const ids=['versionId','protocolVersionId','stageId'] as const
        const parsedIds=Object.fromEntries(ids.map(key=>{const id=assignmentId.safeParse(input[key]);if(!id.success)error(key,'INVALID_VALUE');return [key,id.success?id.data:null]})) as Record<typeof ids[number],string|null>
        if(!source)error('source','INVALID_VALUE')
        const date=civilDate.safeParse(input.date),zone=canonicalZone.safeParse(input.timeZone)
        const visibility=input.visibility==='OWNER_ONLY'||input.visibility==='CLIENT_VISIBLE'?input.visibility:null
        if(!date.success)error('date','INVALID_VALUE')
        if(!zone.success)error('timeZone','INVALID_VALUE')
        if(!visibility)error('visibility','INVALID_VALUE')
        if(zone.success){
          if(!days.has(zone.data))days.set(zone.data,await common.today(zone.data))
          const today=days.get(zone.data)
          if(!today)error('timeZone','INVALID_VALUE')
          else if(date.success&&date.data>today)error('date','INVALID_VALUE')
        }
        if(parsedIds.protocolVersionId&&parsedIds.stageId&&!await common.stage(owner,parsedIds.protocolVersionId,parsedIds.stageId))error('stageId','NOT_FOUND')
        let definition:Field[]|null=null
        if(source&&parsedIds.versionId){
          const key=source+':'+parsedIds.versionId
          if(!definitions.has(key))definitions.set(key,await fields(owner,cardId,source,parsedIds.versionId))
          definition=definitions.get(key)??null
          if(!definition)error('versionId','NOT_FOUND')
        }
        const values:Normalized['values']=[]
        if(definition){
          for(let index=0;index<10;index++){
            const raw=input.scores[index]??null,f=definition[index]
            if(!f){if(raw!==null&&raw!=='')error('score'+(index+1),'EXTRA_SCORE');continue}
            if(raw===null||raw===''){values.push({fieldId:f.fieldId,value:null});continue}
            const normalized=decimal(raw)
            if(normalized===null){error('score'+(index+1),'INVALID_VALUE');continue}
            if(cents(normalized)<cents(f.min)||cents(normalized)>cents(f.max)){error('score'+(index+1),'OUT_OF_RANGE');continue}
            values.push({fieldId:f.fieldId,value:normalized})
          }
        }
        const normalized:Normalized|null=!errors.length&&source&&date.success&&zone.success&&visibility&&parsedIds.versionId&&parsedIds.protocolVersionId&&parsedIds.stageId&&definition?
          {source,versionId:parsedIds.versionId,protocolVersionId:parsedIds.protocolVersionId,stageId:parsedIds.stageId,date:date.data,timeZone:zone.data,visibility,values}:null
        result.push({rowNumber,input,normalized,errors,warnings})
      }
      const counts=new Map<string,number>(),keyOf=(n:Normalized)=>JSON.stringify([n.source,n.versionId,n.protocolVersionId,n.stageId,n.date])
      for(const row of result)if(row.normalized){const k=keyOf(row.normalized);counts.set(k,(counts.get(k)??0)+1)}
      const duplicate=new Map<string,boolean>()
      for(const row of result)if(row.normalized){
        const k=keyOf(row.normalized)
        if((counts.get(k)??0)>1)row.warnings.push({code:'POSSIBLE_DUPLICATE',scope:'WORKBOOK'})
        if(!duplicate.has(k))duplicate.set(k,await queries.duplicate(owner,cardId,row.normalized))
        if(duplicate.get(k))row.warnings.push({code:'POSSIBLE_DUPLICATE',scope:'HISTORY'})
      }
      const readyCount=result.filter(row=>row.normalized!==null).length,errorCount=result.length-readyCount
      const previewHash=readyCount>0&&errorCount===0?digest('history-import-preview-v1',owner,cardId,result.map(row=>({rowNumber:row.rowNumber,normalized:row.normalized,warnings:row.warnings,errors:row.errors}))):null
      return {rows:result,readyCount,errorCount,warningCount:result.filter(row=>row.warnings.length>0).length,previewHash}
    },
    async confirm(owner:string,cardId:string,input:ImportConfirm){
      if(!await common.ownedCard(owner,cardId,true))throw new ManualHistoryError('NOT_FOUND')
      const requestDigest=digest('history-import-request-v1',owner,cardId,{rows:canonicalRows(input.rows),expectedPreviewHash:input.expectedPreviewHash,acknowledgeDuplicates:input.acknowledgeDuplicates})
      // Look up the frozen receipt first. Its own rows now produce history warnings;
      // a valid replay must not be mistaken for a changed preview.
      const existing=await batches.existing(owner,cardId,input.batchRequestId)
      if(existing){
        if(existing.requestDigest!==requestDigest)throw new ImportConfirmError('IMPORT_BATCH_CONFLICT')
        if(existing.records.length!==existing.insertedCount)throw new Error('Import receipt incomplete')
        return {created:false,receipt:{batchId:existing.batchId,insertedCount:existing.insertedCount,records:existing.records}}
      }
      const preview=await api.preview(owner,cardId,input.rows)
      if(preview.errorCount||!preview.previewHash)throw new ManualHistoryError('VALIDATION_ERROR')
      if(preview.previewHash!==input.expectedPreviewHash)throw new ImportConfirmError('IMPORT_PREVIEW_CHANGED')
      if(preview.warningCount&&!input.acknowledgeDuplicates)throw new ImportConfirmError('IMPORT_DUPLICATE_ACK_REQUIRED')
      const batchId=randomUUID(),records:ImportedRecord[]=[]
      await batches.batch(batchId,owner,cardId,input.batchRequestId,requestDigest,preview.readyCount)
      for(const row of preview.rows){
        const n=row.normalized
        if(!n)throw new Error('Validated import row unavailable')
        const commonInput={clientRequestId:randomUUID(),protocolVersionId:n.protocolVersionId,stageId:n.stageId,date:n.date,timeZone:n.timeZone,visibility:n.visibility}
        const result=n.source==='BUILT_IN'?await manual.create(owner,cardId,{...commonInput,testVersionId:n.versionId,scales:n.values.map(v=>({scaleId:v.fieldId,value:v.value}))}):
          await external.create(owner,cardId,{...commonInput,methodVersionId:n.versionId,values:n.values})
        if(!result.created)throw new Error('Import row identity collision')
        const record={rowNumber:row.rowNumber,source:result.record.source,recordId:result.record.recordId}
        await batches.item(batchId,record);records.push(record)
      }
      return {created:true,receipt:{batchId,insertedCount:records.length,records}}
    }
  }
  return api
}
