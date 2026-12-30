import {z} from 'zod'
export const TREND_LIMIT=200
const id=z.uuid(),decimal=z.string().regex(/^-?(?:0|[1-9]\d{0,9})\.\d{2}$/).refine(v=>v!=='-0.00')
const pointBase={attemptId:id,date:z.iso.date(),submittedAt:z.iso.datetime()}
const point=z.discriminatedUnion('status',[z.strictObject({...pointBase,status:z.literal('COMPLETE'),value:decimal}),z.strictObject({...pointBase,status:z.literal('INCOMPLETE'),value:z.null()})])
export const trendSchema=z.strictObject({
 test:z.strictObject({versionId:id,templateId:id,versionNumber:z.int().positive(),title:z.string().min(1).max(200)}),
 scale:z.strictObject({scaleId:id,aggregation:z.enum(['SUM','PERCENT'])}),
 items:z.array(point).min(1).max(TREND_LIMIT),total:z.int().positive(),limit:z.int().min(1).max(TREND_LIMIT),truncated:z.boolean(),
}).refine(t=>t.items.length===Math.min(t.total,t.limit)&&t.truncated===(t.total>t.limit)&&new Set(t.items.map(p=>p.attemptId)).size===t.items.length&&
 t.items.every((p,i)=>{if(p.status==='COMPLETE'&&t.scale.aggregation==='PERCENT'&&(Number(p.value)<0||Number(p.value)>100))return false
 if(i===0)return true
 const prev=t.items[i-1]
 return prev.date<p.date||prev.date===p.date&&(Date.parse(prev.submittedAt)<=Date.parse(p.submittedAt))
 }))
export type ResultTrend=z.infer<typeof trendSchema>
export type TrendSelection={versionId:string;scaleId:string;scaleNumber:number;title:string;versionNumber:number;aggregation:'SUM'|'PERCENT'}