import {z} from 'zod'
import {externalHttpsUrl} from '../test-templates/test-template.schemas.js'
import {assignmentId} from '../test-assignments/assignment.schemas.js'
const revision=z.number().int().min(1).max(2147483646)
const text=(max:number)=>z.string().max(max).refine(value=>!/[\p{Cc}\p{Cf}]/u.test(value))
const url=z.string().max(2048).refine(value=>externalHttpsUrl(value)!==null).transform(value=>externalHttpsUrl(value)!)
const fields={title:text(200).trim().min(1),url,sourceNote:text(500).default('')}
const request={clientRequestId:assignmentId}
export const createDraft=z.strictObject({...request,...fields})
export const patchDraft=z.strictObject({...request,...fields,expectedRevision:revision,expectedBaseVersionId:assignmentId.nullable()})
export const startDraft=z.strictObject({...request,expectedVersionId:assignmentId})
export const publish=z.strictObject({...request,expectedRevision:revision,expectedBaseVersionId:assignmentId.nullable()})
export const archive=z.strictObject({...request,expectedRevision:revision})
export const block=z.strictObject({...request,url,reason:text(200).trim().min(1)})
export const release=z.strictObject({...request,expectedRevision:revision})
export const catalogQuery=z.strictObject({page:z.number().int().min(1).max(10000),limit:z.number().int().min(1).max(50),status:z.enum(['ALL','DRAFT','ACTIVE','ARCHIVED']).default('ALL'),search:text(200).trim().default('')})
export type CatalogQuery=z.output<typeof catalogQuery>
export type DraftInput=z.output<typeof createDraft>
export type PatchInput=z.output<typeof patchDraft>
export type StartInput=z.output<typeof startDraft>
export type PublishInput=z.output<typeof publish>
export type ArchiveInput=z.output<typeof archive>
export type BlockInput=z.output<typeof block>
export type ReleaseInput=z.output<typeof release>
