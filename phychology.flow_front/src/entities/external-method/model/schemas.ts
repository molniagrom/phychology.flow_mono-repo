import {z} from 'zod'
const id=z.uuid()
const label=z.string().min(1).max(200).refine(s=>s===s.trim()&&[...s].every(ch=>{const n=ch.charCodeAt(0);return n>31&&(n<127||n>159)}))
export const externalDecimal=z.string().regex(/^-?(?:0|[1-9]\d{0,9})\.\d{2}$/).refine(v=>v!=='-0.00')
const fieldBase={label,min:externalDecimal,max:externalDecimal}
const fieldInput=z.strictObject(fieldBase).refine(f=>Number(f.min)<=Number(f.max))
export const externalFieldSchema=z.strictObject({id,...fieldBase}).refine(f=>Number(f.min)<=Number(f.max))
const fields=z.array(externalFieldSchema).min(1).max(10).refine(f=>new Set(f.map(x=>x.id)).size===f.length&&new Set(f.map(x=>x.label.toLowerCase())).size===f.length)
export const methodInputSchema=z.strictObject({title:label,fields:z.array(fieldInput).min(1).max(10).refine(f=>new Set(f.map(x=>x.label.toLowerCase())).size===f.length)})
export const methodSummarySchema=z.strictObject({methodId:id,versionId:id,versionNumber:z.int().positive(),title:label})
export const externalMethodSchema=methodSummarySchema.extend({fields})
export const methodPageSchema=z.strictObject({items:z.array(externalMethodSchema).max(50),page:z.int().min(1).max(10000),limit:z.int().min(1).max(50),total:z.int().nonnegative()}).refine(p=>p.items.length<=p.limit&&new Set(p.items.map(m=>m.methodId)).size===p.items.length&&(p.items.length===0||p.total>=(p.page-1)*p.limit+p.items.length))
export type ExternalMethod=z.infer<typeof externalMethodSchema>
export type ExternalMethodInput=z.infer<typeof methodInputSchema>
export type ExternalMethodSummary=z.infer<typeof methodSummarySchema>
export const EXTERNAL_METHOD_LIMIT=20