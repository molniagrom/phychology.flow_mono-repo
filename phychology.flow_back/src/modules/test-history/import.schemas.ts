import {z} from 'zod'
import {assignmentId} from '../test-assignments/assignment.schemas.js'
const cell=z.string().max(128).refine(value=>!/\p{Cc}/u.test(value))
export const importInput=z.strictObject({
  source:cell,versionId:cell,protocolVersionId:cell,stageId:cell,date:cell,timeZone:cell,visibility:cell,
  scores:z.array(cell.nullable()).max(10)
})
export const importRow=importInput.extend({rowNumber:z.number().int().min(2).max(51)})
export const importPreview=z.strictObject({rows:z.array(importRow).max(50).refine(rows=>new Set(rows.map(row=>row.rowNumber)).size===rows.length)})
export const importConfirm=z.strictObject({
  batchRequestId:assignmentId,expectedPreviewHash:z.string().regex(/^[0-9a-f]{64}$/),acknowledgeDuplicates:z.boolean(),
  rows:importPreview.shape.rows.refine(rows=>rows.length>0)
})
export type ImportConfirm=z.output<typeof importConfirm>
export type ImportRow=z.output<typeof importRow>
export type ImportInput=z.output<typeof importInput>
export const importHeaders=['source','versionId','protocolVersionId','stageId','date','timeZone','visibility',...Array.from({length:10},(_,index)=>'score'+(index+1))]
