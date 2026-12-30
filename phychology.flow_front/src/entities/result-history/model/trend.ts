import {z} from 'zod'
export const TREND_LIMIT=200
const id=z.uuid(),decimal=z.string().regex(/^-?(?:0|[1-9]\d{0,9})\.\d{2}$/).refine(v=>v!=='-0.00')
const pointBase={recordId:id,date:z.iso.date()}
const builtIn={...pointBase,source:z.literal('BUILT_IN'),attemptId:id,submittedAt:z.iso.datetime()}
const manual={...pointBase,source:z.literal('MANUAL_HISTORY'),enteredAt:z.iso.datetime()}
const external={...pointBase,source:z.literal('EXTERNAL_ASSIGNMENT'),enteredAt:z.iso.datetime()}
const externalHistory={...pointBase,source:z.literal('EXTERNAL_HISTORY'),enteredAt:z.iso.datetime()}
const point=z.union([z.strictObject({...builtIn,status:z.literal('COMPLETE'),value:decimal}),z.strictObject({...builtIn,status:z.literal('INCOMPLETE'),value:z.null()}),z.strictObject({...manual,status:z.literal('COMPLETE'),value:decimal}),z.strictObject({...manual,status:z.literal('INCOMPLETE'),value:z.null()}),z.strictObject({...external,status:z.literal('COMPLETE'),value:decimal}),z.strictObject({...external,status:z.literal('INCOMPLETE'),value:z.null()}),z.strictObject({...externalHistory,status:z.literal('COMPLETE'),value:decimal}),z.strictObject({...externalHistory,status:z.literal('INCOMPLETE'),value:z.null()})]).refine(p=>p.source!=='BUILT_IN'||p.recordId===p.attemptId)
export const trendSchema=z.strictObject({
 test:z.strictObject({versionId:id,templateId:id,versionNumber:z.int().positive(),title:z.string().min(1).max(200)}),
 scale:z.union([z.strictObject({scaleId:id,aggregation:z.enum(['SUM','PERCENT'])}),z.strictObject({scaleId:id,label:z.string().min(1).max(200),aggregation:z.literal('MANUAL')})]),
 items:z.array(point).min(1).max(TREND_LIMIT),total:z.int().positive(),limit:z.int().min(1).max(TREND_LIMIT),truncated:z.boolean(),
}).refine(t=>t.items.length===Math.min(t.total,t.limit)&&t.truncated===(t.total>t.limit)&&new Set(t.items.map(p=>p.source+':'+p.recordId)).size===t.items.length&&
 t.items.every((p,i)=>{if((t.scale.aggregation==='MANUAL')!==(p.source==='EXTERNAL_ASSIGNMENT'||p.source==='EXTERNAL_HISTORY'))return false;if(p.status==='COMPLETE'&&t.scale.aggregation==='PERCENT'&&(Number(p.value)<0||Number(p.value)>100))return false
 if(i===0)return true
 const prev=t.items[i-1]
 return prev.date<p.date||prev.date===p.date&&(Date.parse(prev.source==='BUILT_IN'?prev.submittedAt:prev.enteredAt)<=Date.parse(p.source==='BUILT_IN'?p.submittedAt:p.enteredAt))
 }))
export type ResultTrend=z.infer<typeof trendSchema>
export type TrendSelection={versionId:string;scaleId:string;scaleNumber:number;title:string;versionNumber:number;aggregation:'SUM'|'PERCENT'|'MANUAL';label?:string}