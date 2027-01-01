import {z} from 'zod'
import {assignmentInputSchema,psychSchema} from '../../assignment/model/schemas.ts'
import {externalInputSchema} from '../../test-template/index.ts'
import {stageTransitionReceiptSchema} from './schemas.ts'
const id=z.uuid(),title=z.string().trim().min(1).max(200).refine(s=>!/[\p{Cc}]/u.test(s)),note=z.string().max(500).refine(s=>!/[\p{Cc}]/u.test(s))
const built=z.strictObject({kind:z.literal('BUILT_IN'),versionId:id})
const external=z.strictObject({kind:z.literal('EXTERNAL'),methodVersionId:id,title,url:externalInputSchema.shape.url,sourceNote:note})
export const recommendationInputSchema=z.discriminatedUnion('kind',[built,external])
export type RecommendationInput=z.infer<typeof recommendationInputSchema>
export const recommendationSourceSchema=z.union([
 built.extend({title,versionNumber:z.int().positive(),templateKind:z.enum(['SCORED','UNSCORED'])}),
 external.extend({versionNumber:z.int().positive()}),
 z.strictObject({kind:z.literal('EXTERNAL'),methodVersionId:id,title,sourceNote:note,versionNumber:z.int().positive(),linkStatus:z.literal('BLOCKED')})
])
export type RecommendationSource=z.infer<typeof recommendationSourceSchema>
const sourceId=(s:RecommendationInput|RecommendationSource)=>s.kind==='BUILT_IN'?'BUILT_IN:'+s.versionId:'EXTERNAL:'+s.methodVersionId
export const recommendationSettingsSchema=z.strictObject({revision:z.int().nonnegative(),items:z.array(recommendationSourceSchema).max(20)}).refine(p=>new Set(p.items.map(sourceId)).size===p.items.length)
export const recommendationSaveSchema=z.strictObject({expectedRevision:z.int().nonnegative(),items:z.array(recommendationInputSchema).max(20)}).refine(p=>new Set(p.items.map(sourceId)).size===p.items.length)
export const transitionPreviewInputSchema=z.strictObject({expectedStageRevision:z.int().positive(),targetStageId:id,expectedRecommendationsRevision:z.int().nonnegative(),items:z.array(assignmentInputSchema).max(20)}).refine(v=>new Set(v.items.map(i=>i.clientRequestId)).size===v.items.length&&v.items.every(i=>i.source.kind==='BUILT_IN'||i.source.methodVersionId!==undefined))
export type TransitionPreviewInput=z.infer<typeof transitionPreviewInputSchema>
export const transitionPreviewSchema=z.strictObject({previewHash:z.string().regex(/^[a-f0-9]{64}$/),items:z.array(z.strictObject({clientRequestId:id,logicalId:id,conflicts:z.array(z.strictObject({assignment:psychSchema})).max(200)})).max(20)}).refine(v=>new Set(v.items.map(i=>i.clientRequestId)).size===v.items.length&&v.items.every(i=>new Set(i.conflicts.map(c=>c.assignment.id)).size===i.conflicts.length))
export type TransitionPreview=z.infer<typeof transitionPreviewSchema>
export const transitionResolutionSchema=z.strictObject({itemRequestId:id,action:z.enum(['CREATE','CONTINUE','FINISH_AND_NEW']),assignmentIds:z.array(id).max(1)}).refine(v=>v.action==='CREATE'?v.assignmentIds.length===0:v.assignmentIds.length===1)
export type TransitionResolution=z.infer<typeof transitionResolutionSchema>
export const transitionConfirmInputSchema=z.strictObject({expectedStageRevision:z.int().positive(),targetStageId:id,expectedRecommendationsRevision:z.int().nonnegative(),items:z.array(assignmentInputSchema).max(20),clientRequestId:id,previewHash:z.string().regex(/^[a-f0-9]{64}$/),resolutions:z.array(transitionResolutionSchema).max(20)})
 .refine(v=>transitionPreviewInputSchema.safeParse({expectedStageRevision:v.expectedStageRevision,targetStageId:v.targetStageId,expectedRecommendationsRevision:v.expectedRecommendationsRevision,items:v.items}).success&&v.items.length===v.resolutions.length&&v.items.every(i=>v.resolutions.some(r=>r.itemRequestId===i.clientRequestId))&&new Set(v.resolutions.map(r=>r.itemRequestId)).size===v.resolutions.length)
export type TransitionConfirmInput=z.infer<typeof transitionConfirmInputSchema>
export const transitionConfirmReceiptSchema=z.strictObject({transition:stageTransitionReceiptSchema,createdAssignmentIds:z.array(id).max(20),continuedAssignmentIds:z.array(id).max(20),finishedAssignmentIds:z.array(id).max(20)}).refine(v=>{const ids=[...v.createdAssignmentIds,...v.continuedAssignmentIds,...v.finishedAssignmentIds];return new Set(ids).size===ids.length})
export type TransitionConfirmReceipt=z.infer<typeof transitionConfirmReceiptSchema>
