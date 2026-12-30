import {z} from 'zod'
import {clientResultSchema,psychResultSchema} from '../../client-attempt/model/result.ts'
const id=z.uuid(),title=z.string().min(1).max(200)
const base={
 attemptId:id,assignmentId:id,occurrenceId:id,slotNo:z.int().min(1).max(60),mode:z.enum(['single','calendar','afterCompletion']),
 date:z.iso.date(),submittedAt:z.iso.datetime(),
 protocol:z.strictObject({versionId:id,title}),stage:z.strictObject({id,title}),
 test:z.strictObject({versionId:id,templateId:id,versionNumber:z.int().positive(),title}),
}
const clientResult=z.union([clientResultSchema.options[1],clientResultSchema.options[2]])
const ownerResult=z.union([psychResultSchema.options[0],psychResultSchema.options[1].extend({visibility:z.enum(['SCORES_ONLY','AFTER_REVIEW'])}).refine(r=>r.visibility==='AFTER_REVIEW'||!r.released)])
const clientRow=z.strictObject({...base,result:clientResult}).refine(r=>r.mode!=='single'||r.slotNo===1)
const ownerRow=z.strictObject({...base,result:ownerResult}).refine(r=>r.mode!=='single'||r.slotNo===1)
export const RESULT_HISTORY_LIMIT=20
const pageBase={page:z.int().min(1).max(10000),limit:z.int().min(1).max(50),total:z.int().nonnegative()}
const validPage=(p:{items:{attemptId:string;occurrenceId:string}[];page:number;limit:number;total:number})=>p.items.length<=p.limit&&new Set(p.items.map(r=>r.attemptId)).size===p.items.length&&new Set(p.items.map(r=>r.occurrenceId)).size===p.items.length&&(p.items.length===0||p.total>=(p.page-1)*p.limit+p.items.length)
export const clientHistorySchema=z.strictObject({...pageBase,items:z.array(clientRow).max(50)}).refine(validPage)
export const ownerHistorySchema=z.strictObject({...pageBase,items:z.array(ownerRow).max(50)}).refine(validPage)
export type ResultHistoryPage=z.infer<typeof clientHistorySchema>|z.infer<typeof ownerHistorySchema>
export type ResultHistoryScope={role:'CLIENT';actorId:string;membershipId:string}|{role:'PSYCHOLOGIST';actorId:string;cardId:string}
export const historyLastPage=(total:number,limit=RESULT_HISTORY_LIMIT)=>Math.max(1,Math.min(10000,Math.ceil(total/limit)))
