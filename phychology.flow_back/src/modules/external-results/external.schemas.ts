import {z} from 'zod'
import {assignmentId} from '../test-assignments/assignment.schemas.js'
import {addCalendarDays} from '../therapy-domain/series-schedule.js'
const text=z.string().max(200).refine(v=>!/[\u0000-\u001f\u007f-\u009f]/.test(v)).transform(v=>v.trim()).pipe(z.string().min(1))
const value=z.string().regex(/^-?(?:0|[1-9]\d{0,9})\.\d{2}$/).refine(v=>v!=='-0.00')
export const cents=(v:string)=>BigInt(v.replace('.',''))
const fieldInput=z.strictObject({label:text,min:value,max:value}).refine(f=>value.safeParse(f.min).success&&value.safeParse(f.max).success&&cents(f.min)<=cents(f.max))
const fieldsInput=z.array(fieldInput).min(1).max(10).refine(items=>new Set(items.map(f=>f.label.toLowerCase())).size===items.length)
export const methodCreate=z.strictObject({clientRequestId:assignmentId,title:text,fields:fieldsInput})
export const methodAppend=z.strictObject({expectedVersionId:assignmentId,title:text,fields:fieldsInput})
export const methodFields=z.array(z.strictObject({id:assignmentId,label:text,min:value,max:value}).refine(f=>value.safeParse(f.min).success&&value.safeParse(f.max).success&&cents(f.min)<=cents(f.max))).min(1).max(10)
  .refine(items=>new Set(items.map(f=>f.id)).size===items.length&&new Set(items.map(f=>f.label.toLowerCase())).size===items.length)
export const externalValues=z.array(z.strictObject({fieldId:assignmentId,value:value.nullable()})).min(1).max(10).refine(items=>new Set(items.map(v=>v.fieldId)).size===items.length)
export const resultCreate=z.strictObject({clientRequestId:assignmentId,date:z.string().refine(v=>{try{return addCalendarDays(v,0)===v}catch{return false}}),values:externalValues})
export const resultCorrect=z.strictObject({clientRequestId:assignmentId,expectedRevision:z.number().int().min(1).max(2147483646),values:externalValues})
export type MethodCreate=z.output<typeof methodCreate>
export type MethodAppend=z.output<typeof methodAppend>
export type MethodField=z.output<typeof methodFields>[number]
export type ResultCreate=z.output<typeof resultCreate>
export type ResultCorrect=z.output<typeof resultCorrect>
export type ExternalValue=z.output<typeof externalValues>[number]
export function canonicalValues(fields:MethodField[],input:unknown):ExternalValue[]|null{
  const parsed=externalValues.safeParse(input)
  if(!parsed.success||parsed.data.length!==fields.length)return null
  const byId=new Map(parsed.data.map(item=>[item.fieldId,item.value]))
  const out:ExternalValue[]=[]
  for(const f of fields){
    if(!byId.has(f.id))return null
    const v=byId.get(f.id)!
    if(v!==null&&(cents(v)<cents(f.min)||cents(v)>cents(f.max)))return null
    out.push({fieldId:f.id,value:v})
  }
  return out
}