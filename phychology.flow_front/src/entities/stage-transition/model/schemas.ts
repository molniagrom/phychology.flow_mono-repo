import {z} from 'zod'
const uuid=z.uuid()
const stageSchema=z.strictObject({id:uuid,title:z.string().min(1).max(200).refine(s=>s===s.trim()&&!s.includes('\u0000')),position:z.int().min(1).max(30)})
export const stageTransitionContextSchema=z.strictObject({
 protocolVersionId:uuid,currentStageId:uuid,stageRevision:z.int().positive(),
 stages:z.array(stageSchema).min(1).max(30),recommendations:z.tuple([])
}).refine(c=>c.stages.some(s=>s.id===c.currentStageId)&&c.stages.every((s,i)=>s.position===i+1)&&new Set(c.stages.map(s=>s.id)).size===c.stages.length)
export type StageTransitionContext=z.infer<typeof stageTransitionContextSchema>
export const stageTransitionInputSchema=z.strictObject({clientRequestId:uuid,expectedStageRevision:z.int().positive(),targetStageId:uuid})
export type StageTransitionInput=z.infer<typeof stageTransitionInputSchema>
export const stageTransitionReceiptSchema=z.strictObject({id:uuid,protocolVersionId:uuid,fromStageId:uuid,toStageId:uuid,fromRevision:z.int().positive(),toRevision:z.int().positive(),changedAt:z.iso.datetime()})
 .refine(t=>t.fromStageId!==t.toStageId&&t.toRevision===t.fromRevision+1)
export type StageTransitionReceipt=z.infer<typeof stageTransitionReceiptSchema>
