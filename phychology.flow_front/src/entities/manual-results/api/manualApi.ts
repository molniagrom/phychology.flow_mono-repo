import {z} from 'zod'
import {request,ProtocolError} from '../../../shared/api/http.ts'
import {decode} from '../../../shared/api/validation.ts'
import {historicalCatalogSchema,HISTORICAL_CATALOG_LIMIT,historyFieldsSchema,manualInputSchema,manualReceiptSchema,type HistoricalInput,externalHistoricalCatalogSchema,externalHistoricalInputSchema,externalHistoricalReceiptSchema,type ExternalHistoricalInput} from '../model/schemas.ts'
const id=z.uuid()
type OwnerScope={actorId:string;cardId:string}
const path=(scope:OwnerScope)=>'/psychologist/client-cards/'+id.parse(scope.cardId)+'/results/history'
const options=(scope:OwnerScope,signal?:AbortSignal)=>({headers:{'X-Expected-Psychologist-Id':id.parse(scope.actorId)},signal,redirect:'error' as const,referrerPolicy:'no-referrer' as const})
export async function getHistoricalFields(scope:OwnerScope,versionId:string,signal?:AbortSignal){
 const version=id.parse(versionId)
 const result=decode(historyFieldsSchema,await request(path(scope)+'/fields?'+new URLSearchParams({versionId:version}),options(scope,signal)))
 if(result.test.versionId!==version)throw new ProtocolError()
 return result
}
export async function createHistoricalResult(scope:OwnerScope,input:HistoricalInput,signal?:AbortSignal){
 const body=manualInputSchema.parse(input)
 const result=decode(manualReceiptSchema,await request(path(scope),{...options(scope,signal),method:'POST',body:JSON.stringify(body)})).record
 if(result.entrySource!=='MANUAL'||result.test.versionId!==body.testVersionId||result.protocol.versionId!==body.protocolVersionId||result.stage.id!==body.stageId||result.date!==body.date||result.result.visibility!==body.visibility||result.result.scales.length!==body.scales.length||result.result.scales.some(scale=>!body.scales.some(s=>s.scaleId===scale.scaleId&&s.value===scale.value)))throw new ProtocolError()
 return result
}
export async function releaseHistoricalResult(scope:OwnerScope,recordId:string,signal?:AbortSignal,source:'MANUAL_HISTORY'|'EXTERNAL_HISTORY'='MANUAL_HISTORY'){
 return decode(z.strictObject({released:z.literal(true)}),await request((source==='EXTERNAL_HISTORY'?externalPath(scope):path(scope))+'/'+id.parse(recordId)+'/release',{...options(scope,signal),method:'POST',body:'{}'}))
}
export async function getHistoricalVersions(scope:OwnerScope,kind:'test'|'protocol',page:number,signal?:AbortSignal){
 const checked=z.int().min(1).max(10000).parse(page),limit=HISTORICAL_CATALOG_LIMIT
 const response=decode(historicalCatalogSchema,await request(path(scope)+'/'+(kind==='test'?'test-versions':'protocol-versions')+'?'+new URLSearchParams({page:String(checked),limit:String(limit)}),options(scope,signal)))
 if(response.page!==checked||response.limit!==limit)throw new ProtocolError()
 return response
}
const externalPath=(scope:OwnerScope)=>'/psychologist/client-cards/'+id.parse(scope.cardId)+'/results/external-history'
export async function getExternalHistoricalVersions(scope:OwnerScope,page:number,signal?:AbortSignal){
 const checked=z.int().min(1).max(10000).parse(page),limit=HISTORICAL_CATALOG_LIMIT
 const response=decode(externalHistoricalCatalogSchema,await request(externalPath(scope)+'/method-versions?'+new URLSearchParams({page:String(checked),limit:String(limit)}),options(scope,signal)))
 if(response.page!==checked||response.limit!==limit)throw new ProtocolError()
 return response
}
export async function createExternalHistoricalResult(scope:OwnerScope,input:ExternalHistoricalInput,signal?:AbortSignal){
 const body=externalHistoricalInputSchema.parse(input)
 const result=decode(externalHistoricalReceiptSchema,await request(externalPath(scope),{...options(scope,signal),method:'POST',body:JSON.stringify(body)})).record
 if(result.entrySource!=='MANUAL'||result.test.versionId!==body.methodVersionId||result.protocol.versionId!==body.protocolVersionId||result.stage.id!==body.stageId||result.date!==body.date||result.result.visibility!==body.visibility||result.result.scales.length!==body.values.length||result.result.scales.some(scale=>!body.values.some(v=>v.fieldId===scale.scaleId&&v.value===scale.value)))throw new ProtocolError()
 return result
}
