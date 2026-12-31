import {z} from 'zod'
import {recurringInput,visibility,type PsychAssignment} from './schemas.ts'

const total=z.int().min(2).max(60)
const hash=z.string().regex(/^[0-9a-f]{64}$/)
const date=z.iso.date().refine(value=>!value.startsWith('0000-'))
const extend=z.strictObject({kind:z.literal('EXTEND'),expectedTotal:total,additionalSlots:z.int().min(1).max(58)})
  .refine(input=>input.expectedTotal+input.additionalSlots<=60)
const start=z.strictObject({kind:z.literal('NEW'),expectedTotal:total,schedule:recurringInput,resultVisibility:visibility})
const confirmation={clientRequestId:z.uuid(),previewHash:hash}
export const continuationInputSchema=z.discriminatedUnion('kind',[extend,start])
export const confirmationSchema=z.discriminatedUnion('kind',[extend.safeExtend(confirmation),start.extend(confirmation)])
export const previewSchema=z.strictObject({
  previewHash:hash,previousTotal:total,total,nextPlannedDate:date,nextOpensOn:date,
})
export const receiptSchema=z.strictObject({
  kind:z.enum(['EXTEND','NEW']),sourceAssignmentId:z.uuid(),assignmentId:z.uuid(),previousTotal:total,total,
})
export type ContinuationInput=z.infer<typeof continuationInputSchema>
export type ContinuationConfirmation=z.infer<typeof confirmationSchema>
export type ContinuationPreview=z.infer<typeof previewSchema>
export function continuationSource({source,schedule}:PsychAssignment){
  if(source.kind!=='BUILT_IN'||!source.templateKind||source.continuationUsed!==false||
    schedule.mode==='single'||schedule.availability!=='COMPLETED'||schedule.completed!==schedule.total)return null
  return {templateKind:source.templateKind,schedule,visibility:source.resultVisibility}
}
export function targetTotal(input:ContinuationInput){
  return input.kind==='NEW'?input.schedule.total:input.expectedTotal+input.additionalSlots
}
