import {z} from 'zod'
import {ProtocolError,request} from '../../../shared/api/http.ts'
import {decode} from '../../../shared/api/validation.ts'
import {assignmentCreateInputSchema} from '../model/schemas.ts'
const uuid=z.uuid()
export const assignmentBundleInputSchema=z.strictObject({clientRequestId:uuid,expectedStageRevision:z.int().positive(),items:z.array(assignmentCreateInputSchema).min(1).max(20)}).refine(v=>v.items.every(i=>i.schedule.mode==='single')&&new Set(v.items.map(i=>i.clientRequestId)).size===v.items.length)
export type AssignmentBundleInput=z.infer<typeof assignmentBundleInputSchema>
export const bundleReceiptSchema=z.strictObject({batchId:uuid,assignmentIds:z.array(uuid).min(1).max(20)}).refine(v=>new Set(v.assignmentIds).size===v.assignmentIds.length)
export type BundleReceipt=z.infer<typeof bundleReceiptSchema>
export async function createAssignmentBundle(actorId:string,cardId:string,input:AssignmentBundleInput,signal?:AbortSignal){
 const body=assignmentBundleInputSchema.parse(input)
 const receipt=decode(bundleReceiptSchema,await request('/psychologist/client-cards/'+uuid.parse(cardId)+'/assignments/bundle',{method:'POST',headers:{'X-Expected-Psychologist-Id':uuid.parse(actorId)},body:JSON.stringify(body),signal,redirect:'error',referrerPolicy:'no-referrer'}))
 if(receipt.assignmentIds.length!==body.items.length)throw new ProtocolError()
 return receipt
}
