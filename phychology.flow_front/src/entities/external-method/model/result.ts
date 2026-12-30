import {z} from 'zod'
import {externalDecimal,externalMethodSchema,methodSummarySchema} from './schemas.ts'
const id=z.uuid(),title=z.string().min(1).max(200)
const values=z.array(z.strictObject({fieldId:id,value:externalDecimal.nullable()})).min(1).max(10).refine(v=>new Set(v.map(x=>x.fieldId)).size===v.length)
export const externalCreateSchema=z.strictObject({clientRequestId:id,date:z.iso.date(),values})
export const externalCorrectionSchema=z.strictObject({expectedRevision:z.int().positive(),clientRequestId:id,values})
const recordValues=z.array(z.strictObject({fieldId:id,label:title,value:externalDecimal.nullable()})).min(1).max(10).refine(v=>new Set(v.map(x=>x.fieldId)).size===v.length)
export const externalRecordSchema=z.strictObject({recordId:id,revision:z.int().positive(),date:z.iso.date(),enteredAt:z.iso.datetime(),authorRole:z.enum(['CLIENT','PSYCHOLOGIST']),method:methodSummarySchema,values:recordValues,protocol:z.strictObject({versionId:id,title}),stage:z.strictObject({id,title})})
export const externalResultSchema=z.strictObject({method:externalMethodSchema,record:externalRecordSchema.nullable(),canEdit:z.boolean()}).refine(r=>{
 if(!r.record)return !r.canEdit
 const m=r.method,x=r.record
 return x.method.methodId===m.methodId&&x.method.versionId===m.versionId&&x.method.versionNumber===m.versionNumber&&x.method.title===m.title&&x.values.length===m.fields.length&&x.values.every((v,i)=>v.fieldId===m.fields[i].id&&v.label===m.fields[i].label&&(v.value===null||Number(v.value)>=Number(m.fields[i].min)&&Number(v.value)<=Number(m.fields[i].max)))
})
export type ExternalResult=z.infer<typeof externalResultSchema>
export type ExternalRecord=z.infer<typeof externalRecordSchema>
export type ExternalCreate=z.infer<typeof externalCreateSchema>
export type ExternalCorrection=z.infer<typeof externalCorrectionSchema>
export type ExternalResultScope={role:'PSYCHOLOGIST';actorId:string;cardId:string;assignmentId:string;methodVersionId:string}|{role:'CLIENT';actorId:string;membershipId:string;assignmentId:string;methodVersionId:string}