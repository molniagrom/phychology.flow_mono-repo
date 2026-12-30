import {z} from 'zod'
import {externalMethodSchema} from '../../external-method/model/schemas.ts'
import {historyTestSchema,ownerManualRowSchema,ownerExternalHistoricalRowSchema} from '../../result-history/model/schemas.ts'
const id=z.uuid()
const zone=z.string().max(128).transform(value=>{if(value!=='UTC'&&!/^[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+){1,3}$/.test(value))return '';try{return new Intl.DateTimeFormat('en-US',{timeZone:value}).resolvedOptions().timeZone??''}catch{return ''}}).pipe(z.string().min(1))
export const manualDecimal=z.string().regex(/^-?(?:0|[1-9]\d{0,9})\.\d{2}$/).refine(v=>v!=='-0.00')
const scaleField=z.strictObject({scaleId:id,aggregation:z.enum(['SUM','PERCENT']),min:manualDecimal,max:manualDecimal}).refine(s=>Number(s.min)<=Number(s.max)&&(s.aggregation==='SUM'||Number(s.min)>=0&&Number(s.max)<=100))
export const historyFieldsSchema=z.strictObject({test:historyTestSchema,scales:z.array(scaleField).min(1).max(10).refine(s=>new Set(s.map(x=>x.scaleId)).size===s.length)})
export const manualInputSchema=z.strictObject({clientRequestId:id,testVersionId:id,protocolVersionId:id,stageId:id,date:z.iso.date().refine(v=>!v.startsWith('0000-')),timeZone:zone,visibility:z.enum(['OWNER_ONLY','CLIENT_VISIBLE']),scales:z.array(z.strictObject({scaleId:id,value:manualDecimal.nullable()})).min(1).max(10).refine(s=>new Set(s.map(x=>x.scaleId)).size===s.length)})
export const manualReceiptSchema=z.strictObject({record:ownerManualRowSchema})
export type HistoricalInput=z.infer<typeof manualInputSchema>
export type HistoryFields=z.infer<typeof historyFieldsSchema>
export type HistoricalRecord=z.infer<typeof ownerManualRowSchema>
export const HISTORICAL_CATALOG_LIMIT=20
export const historicalVersionSchema=historyTestSchema
export const historicalCatalogSchema=z.strictObject({items:z.array(historicalVersionSchema).max(50),page:z.int().min(1).max(10000),limit:z.int().min(1).max(50),total:z.int().nonnegative()}).refine(p=>p.items.length<=p.limit&&new Set(p.items.map(t=>t.versionId)).size===p.items.length&&(p.items.length===0||p.total>=(p.page-1)*p.limit+p.items.length))
export type HistoricalVersion=z.infer<typeof historicalVersionSchema>
export const externalHistoricalCatalogSchema=z.strictObject({items:z.array(externalMethodSchema).max(50),page:z.int().min(1).max(10000),limit:z.int().min(1).max(50),total:z.int().nonnegative()}).refine(p=>p.items.length<=p.limit&&new Set(p.items.map(m=>m.versionId)).size===p.items.length&&(p.items.length===0||p.total>=(p.page-1)*p.limit+p.items.length))
export const externalHistoricalInputSchema=manualInputSchema.omit({testVersionId:true,scales:true}).extend({methodVersionId:id,values:z.array(z.strictObject({fieldId:id,value:manualDecimal.nullable()})).min(1).max(10).refine(s=>new Set(s.map(x=>x.fieldId)).size===s.length)})
export const externalHistoricalReceiptSchema=z.strictObject({record:ownerExternalHistoricalRowSchema})
export type ExternalHistoricalInput=z.infer<typeof externalHistoricalInputSchema>
export type AnyHistoricalInput=HistoricalInput|ExternalHistoricalInput
export type HistoricalSource='BUILT_IN'|'EXTERNAL'
