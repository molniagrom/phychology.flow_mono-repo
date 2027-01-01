import {z} from 'zod'
import {externalDecimal} from '../../external-method/model/schemas.ts'
import {clientResultSchema,psychResultSchema} from '../../client-attempt/model/result.ts'
const id=z.uuid(),title=z.string().min(1).max(200)
export const historyTestSchema=z.strictObject({versionId:id,templateId:id,versionNumber:z.int().positive(),title})
const shared={recordId:id,date:z.iso.date(),protocol:z.strictObject({versionId:id,title}),stage:z.strictObject({id,title}),test:historyTestSchema}
const builtIn={...shared,source:z.literal('BUILT_IN'),attemptId:id,assignmentId:id,occurrenceId:id,slotNo:z.int().min(1).max(60),mode:z.enum(['single','calendar','afterCompletion']),submittedAt:z.iso.datetime()}
const manual={...shared,source:z.literal('MANUAL_HISTORY'),entrySource:z.enum(['MANUAL','EXCEL_IMPORT']),enteredAt:z.iso.datetime()}
const externalScaleBase={scaleId:id,label:title,aggregation:z.literal('MANUAL')}
const externalScale=z.discriminatedUnion('status',[z.strictObject({...externalScaleBase,status:z.literal('COMPLETE'),value:externalDecimal}),z.strictObject({...externalScaleBase,status:z.literal('INCOMPLETE'),value:z.null()})])
const externalResult=z.strictObject({status:z.literal('SCORED'),scales:z.array(externalScale).min(1).max(10).refine(s=>new Set(s.map(x=>x.scaleId)).size===s.length)})
const externalHistorical={...shared,source:z.literal('EXTERNAL_HISTORY'),entrySource:z.enum(['MANUAL','EXCEL_IMPORT']),enteredAt:z.iso.datetime(),authorRole:z.literal('PSYCHOLOGIST')}
export const ownerExternalHistoricalRowSchema=z.strictObject({...externalHistorical,result:externalResult.extend({visibility:z.enum(['OWNER_ONLY','CLIENT_VISIBLE']),released:z.boolean()}).refine(r=>r.visibility==='OWNER_ONLY'||!r.released)})
export const clientExternalHistoricalRowSchema=z.strictObject({...externalHistorical,result:externalResult})
export const externalHistoryRowSchema=z.strictObject({...shared,source:z.literal('EXTERNAL_ASSIGNMENT'),assignmentId:id,occurrenceId:id,slotNo:z.literal(1),mode:z.literal('single'),enteredAt:z.iso.datetime(),authorRole:z.enum(['CLIENT','PSYCHOLOGIST']),revision:z.int().positive(),result:z.strictObject({status:z.literal('SCORED'),scales:z.array(externalScale).min(1).max(10).refine(s=>new Set(s.map(x=>x.scaleId)).size===s.length)})})
const clientResult=z.union([clientResultSchema.options[1],clientResultSchema.options[2]])
const ownerResult=z.union([psychResultSchema.options[0],psychResultSchema.options[1].extend({visibility:z.enum(['SCORES_ONLY','AFTER_REVIEW'])}).refine(r=>r.visibility==='AFTER_REVIEW'||!r.released)])
export const ownerManualResultSchema=psychResultSchema.options[1].extend({visibility:z.enum(['OWNER_ONLY','CLIENT_VISIBLE'])}).refine(r=>r.visibility==='OWNER_ONLY'||!r.released)
export const ownerManualRowSchema=z.strictObject({...manual,result:ownerManualResultSchema})
const clientBuiltIn=z.strictObject({...builtIn,result:clientResult}).omit({slotNo:true}).refine(r=>r.recordId===r.attemptId)
const clientExternalHistory=externalHistoryRowSchema.omit({slotNo:true})
const clientRow=z.union([clientBuiltIn,z.strictObject({...manual,result:clientResultSchema.options[2]}),clientExternalHistory,clientExternalHistoricalRowSchema])
const ownerRow=z.union([z.strictObject({...builtIn,result:ownerResult}).refine(r=>r.recordId===r.attemptId&&(r.mode!=='single'||r.slotNo===1)),ownerManualRowSchema,externalHistoryRowSchema,ownerExternalHistoricalRowSchema])
export const RESULT_HISTORY_LIMIT=20
const pageBase={page:z.int().min(1).max(10000),limit:z.int().min(1).max(50),total:z.int().nonnegative()}
const validPage=(p:{items:({recordId:string;source:'BUILT_IN'|'EXTERNAL_ASSIGNMENT';occurrenceId:string}|{recordId:string;source:'MANUAL_HISTORY'|'EXTERNAL_HISTORY'})[];page:number;limit:number;total:number})=>p.items.length<=p.limit&&new Set(p.items.map(r=>r.source+':'+r.recordId)).size===p.items.length&&new Set(p.items.flatMap(r=>'occurrenceId' in r?[r.occurrenceId]:[])).size===p.items.filter(r=>'occurrenceId' in r).length&&(p.items.length===0||p.total>=(p.page-1)*p.limit+p.items.length)
export const clientHistorySchema=z.strictObject({...pageBase,items:z.array(clientRow).max(50)}).refine(validPage)
export const ownerHistorySchema=z.strictObject({...pageBase,items:z.array(ownerRow).max(50)}).refine(validPage)
export type ResultHistoryPage=z.infer<typeof clientHistorySchema>|z.infer<typeof ownerHistorySchema>
export type ResultHistoryScope={role:'CLIENT';actorId:string;membershipId:string}|{role:'PSYCHOLOGIST';actorId:string;cardId:string}
export const historyLastPage=(total:number,limit=RESULT_HISTORY_LIMIT)=>Math.max(1,Math.min(10000,Math.ceil(total/limit)))