import {z} from 'zod'
import {assignmentCreate,assignmentId} from '../test-assignments/assignment.schemas.js'
import {externalHttpsUrl} from '../test-templates/test-template.schemas.js'
const text=(max:number)=>z.string().max(max).refine(v=>!/[\u0000-\u001f\u007f-\u009f]/.test(v))
export const recommendationItem=z.discriminatedUnion('kind',[
  z.strictObject({kind:z.literal('BUILT_IN'),versionId:assignmentId}),
  z.strictObject({kind:z.literal('EXTERNAL'),methodVersionId:assignmentId,title:text(200).trim().min(1),url:z.string().max(2048).refine(v=>externalHttpsUrl(v)!==null).transform(v=>externalHttpsUrl(v)!),sourceNote:text(500)})
])
export const recommendationWrite=z.strictObject({expectedRevision:z.number().int().min(0).max(2147483646),items:z.array(recommendationItem).max(20)})
export const planInput=z.strictObject({expectedStageRevision:z.number().int().min(1).max(2147483646),targetStageId:assignmentId,expectedRecommendationsRevision:z.number().int().min(0).max(2147483646),items:z.array(assignmentCreate).max(20).refine(v=>v.every(i=>i.source.kind==='BUILT_IN'||!!i.source.methodVersionId))})
const resolution=z.strictObject({itemRequestId:assignmentId,action:z.enum(['CREATE','CONTINUE','FINISH_AND_NEW']),assignmentIds:z.array(assignmentId).max(20)})
export const confirmationInput=planInput.extend({clientRequestId:assignmentId,previewHash:z.string().regex(/^[a-f0-9]{64}$/),resolutions:z.array(resolution).max(20)})
export type RecommendationItem=z.output<typeof recommendationItem>
export type RecommendationWrite=z.output<typeof recommendationWrite>
export type PlanInput=z.output<typeof planInput>
export type ConfirmationInput=z.output<typeof confirmationInput>
