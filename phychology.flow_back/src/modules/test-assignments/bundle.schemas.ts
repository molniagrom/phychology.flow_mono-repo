import {z} from 'zod'
import {assignmentCreateWithCatalog,assignmentId} from './assignment.schemas.js'
export const bundleCreate=z.strictObject({
  clientRequestId:assignmentId,expectedStageRevision:z.int().min(1).max(2147483647),
  items:z.array(assignmentCreateWithCatalog).min(1).max(20),
}).refine(input=>input.items.every(item=>item.schedule.mode==='single')&&new Set(input.items.map(item=>item.clientRequestId)).size===input.items.length)
export type BundleInput=z.output<typeof bundleCreate>
