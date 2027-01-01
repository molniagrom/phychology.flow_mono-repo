import {z} from 'zod'
import {regularOccurrenceWindow,openingWindow} from '../therapy-domain/series-schedule.js'
import {externalHttpsUrl} from '../test-templates/test-template.schemas.js'

export const assignmentId=z.uuid().transform(id=>id.toLowerCase())
export const assignmentPage=z.strictObject({page:z.number().int().min(1).max(10000),limit:z.number().int().min(1).max(50)})
function zone(value:string):string|null {
  if(value!=='UTC'&&!/^[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+){1,3}$/.test(value))return null
  try{return new Intl.DateTimeFormat('en-US',{timeZone:value}).resolvedOptions().timeZone??null}catch{return null}
}
const commonSchedule={
  firstDate:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  timeZone:z.string().max(128).refine(value=>zone(value)!==null).transform(value=>zone(value)!),
  earlyOpeningDays:z.number().int().min(0).max(30),
}
const recurring={...commonSchedule,total:z.number().int().min(2).max(60),intervalDays:z.number().int().min(1).max(365)}
const schedule=z.discriminatedUnion('mode',[
  z.strictObject({...commonSchedule,mode:z.literal('single'),total:z.literal(1)}),
  z.strictObject({...recurring,mode:z.literal('calendar'),missedPolicy:z.enum(['continue','pause'])}),
  z.strictObject({...recurring,mode:z.literal('afterCompletion')}),
]).refine(value=>{try{
  regularOccurrenceWindow(value,1)
  if(value.mode==='calendar')regularOccurrenceWindow(value,value.total)
  return true
}catch{return false}})
const text=(max:number)=>z.string().max(max).refine(value=>!/[\u0000-\u001f\u007f-\u009f]/.test(value))
const source=z.discriminatedUnion('kind',[
  z.strictObject({kind:z.literal('BUILT_IN'),versionId:assignmentId,resultVisibility:z.enum(['FULL','AFTER_REVIEW','SCORES_ONLY'])}),
  z.strictObject({kind:z.literal('EXTERNAL'),title:text(200).trim().min(1),
    url:z.string().max(2048).refine(value=>externalHttpsUrl(value)!==null).transform(value=>externalHttpsUrl(value)!),
    sourceNote:text(500).default(''),methodVersionId:assignmentId.optional(),
  }),
])
export const assignmentCreate=z.strictObject({clientRequestId:assignmentId,schedule,source}).refine(value=>value.source.kind==='BUILT_IN'||value.schedule.mode==='single')
export type AssignmentInput=z.output<typeof assignmentCreate>
export const assignmentCreateWithCatalog=z.union([assignmentCreate,z.strictObject({
  clientRequestId:assignmentId,schedule:schedule.refine(s=>s.mode==='single'),
  source:z.strictObject({kind:z.literal('EXTERNAL'),catalogVersionId:assignmentId,methodVersionId:assignmentId.optional()})
})])
export type AssignmentCreateInput=z.output<typeof assignmentCreateWithCatalog>
export type AssignmentPage=z.output<typeof assignmentPage>
const expectedTotal=z.number().int().min(2).max(60)
const extend={kind:z.literal('EXTEND'),expectedTotal,additionalSlots:z.number().int().min(1).max(58)}
const fresh={kind:z.literal('NEW'),expectedTotal,schedule:schedule.refine(value=>value.mode!=='single'),
  resultVisibility:z.enum(['FULL','AFTER_REVIEW','SCORES_ONLY'])}
const confirmation={clientRequestId:assignmentId,previewHash:z.string().regex(/^[0-9a-f]{64}$/)}
export const continuationPreview=z.discriminatedUnion('kind',[z.strictObject(extend),z.strictObject(fresh)])
export const continuationConfirm=z.discriminatedUnion('kind',[
  z.strictObject({...extend,...confirmation}),z.strictObject({...fresh,...confirmation}),
])
export type ContinuationInput=z.output<typeof continuationPreview>
export type ContinuationConfirmation=z.output<typeof continuationConfirm>

const decisionBase={expectedRevision:z.number().int().min(0).max(2147483646),clientRequestId:assignmentId}
export const occurrenceDecision=z.discriminatedUnion('kind',[
  z.strictObject({...decisionBase,kind:z.literal('CANCEL')}),
  z.strictObject({...decisionBase,kind:z.literal('TRANSFER'),plannedDate:z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(date=>{try{openingWindow(date,0);return true}catch{return false}})}),
])
export type OccurrenceDecisionInput=z.output<typeof occurrenceDecision>
