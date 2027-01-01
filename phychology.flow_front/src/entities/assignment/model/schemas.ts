import {z} from 'zod'
import {externalInputSchema} from '../../test-template/index.ts'

const uuid=z.uuid(),stamp=z.iso.datetime(),civil=z.iso.date().refine(s=>!s.startsWith('0000-'))
export const ASSIGNMENT_LIMIT=20
const title=z.string().min(1).max(200).refine(s=>s===s.trim()&&!s.includes('\u0000'))
const normalizeZone=(s:string)=>{if(s!=='UTC'&&!/^[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+){1,3}$/.test(s))return null;try{return new Intl.DateTimeFormat('en-US',{timeZone:s}).resolvedOptions().timeZone??null}catch{return null}}
const timeZone=z.string().max(128).refine(s=>normalizeZone(s)!==null).transform(s=>normalizeZone(s)!)
const scheduleCommon={firstDate:civil,timeZone,earlyOpeningDays:z.int().min(0).max(30)}
const singleSchedule=z.strictObject({...scheduleCommon,mode:z.literal('single'),total:z.literal(1)})
const recurringCommon={...scheduleCommon,total:z.int().min(2).max(60),intervalDays:z.int().min(1).max(365)}
const calendarSchedule=z.strictObject({...recurringCommon,mode:z.literal('calendar'),missedPolicy:z.enum(['continue','pause'])})
const completionSchedule=z.strictObject({...recurringCommon,mode:z.literal('afterCompletion')})
const scheduleInput=z.discriminatedUnion('mode',[singleSchedule,calendarSchedule,completionSchedule])
export const recurringInput=z.discriminatedUnion('mode',[calendarSchedule,completionSchedule])
const singleScheduleSchema=singleSchedule.extend({opensOn:civil,availability:z.enum(['NOT_YET_OPEN','AVAILABLE_EARLY','AVAILABLE','FINISHED']),finishedAt:stamp.optional()})
 .refine(s=>Date.parse(s.firstDate+'T00:00:00Z')-Date.parse(s.opensOn+'T00:00:00Z')===s.earlyOpeningDays*86400000&&(s.availability==='FINISHED')===(s.finishedAt!==undefined))
const recurringProjection={opensOn:civil,availability:z.enum(['NOT_YET_OPEN','AVAILABLE_EARLY','AVAILABLE','PAUSED','COMPLETED','ENDED_WITH_MISSES','FINISHED']),finishedAt:stamp.optional(),completed:z.int().min(0).max(60),cancelled:z.int().min(0).max(60),nextOccurrenceId:uuid.nullable(),nextPlannedDate:civil.nullable(),nextOpensOn:civil.nullable()}
const validSeries=(s:z.infer<typeof calendarSchedule>&z.infer<z.ZodObject<typeof recurringProjection>>|z.infer<typeof completionSchedule>&z.infer<z.ZodObject<typeof recurringProjection>>)=>{
 if(s.completed+s.cancelled>s.total||Date.parse(s.firstDate+'T00:00:00Z')-Date.parse(s.opensOn+'T00:00:00Z')!==s.earlyOpeningDays*86400000)return false
 if((s.availability==='FINISHED')!==(s.finishedAt!==undefined))return false
 if(s.availability==='FINISHED')return s.completed<s.total&&s.nextOccurrenceId===null&&s.nextPlannedDate===null&&s.nextOpensOn===null
 const terminal=s.availability==='COMPLETED'||s.availability==='ENDED_WITH_MISSES'
 if(terminal)return s.nextOccurrenceId===null&&s.nextPlannedDate===null&&s.nextOpensOn===null&&(s.availability==='COMPLETED'?s.completed===s.total:s.completed<s.total&&s.mode==='calendar')
 return s.completed<s.total&&s.nextOccurrenceId!==null&&s.nextPlannedDate!==null&&s.nextOpensOn!==null&&Date.parse(s.nextPlannedDate+'T00:00:00Z')-Date.parse(s.nextOpensOn+'T00:00:00Z')===s.earlyOpeningDays*86400000
}
const calendarScheduleSchema=calendarSchedule.extend(recurringProjection).refine(validSeries)
const completionScheduleSchema=completionSchedule.extend(recurringProjection).refine(validSeries)
const scheduleSchema=z.discriminatedUnion('mode',[singleScheduleSchema,calendarScheduleSchema,completionScheduleSchema])
export type RecurringSchedule=z.infer<typeof calendarScheduleSchema>|z.infer<typeof completionScheduleSchema>
export const visibility=z.enum(['FULL','SCORES_ONLY','AFTER_REVIEW'])
export type ResultVisibility = z.infer<typeof visibility>
export function availableVisibility(kind:'SCORED'|'UNSCORED'|undefined, value:string):value is ResultVisibility{
 return !!kind && (value==='AFTER_REVIEW'||value===(kind==='SCORED'?'SCORES_ONLY':'FULL'))
}
const builtInInput=z.strictObject({kind:z.literal('BUILT_IN'),versionId:uuid,resultVisibility:visibility})
const noControls=(s:string)=>[...s].every(ch=>{const n=ch.charCodeAt(0);return n>31&&(n<127||n>159)})
const externalSource=z.strictObject({kind:z.literal('EXTERNAL'),title:z.string().max(200).refine(noControls).transform(s=>s.trim()).pipe(z.string().min(1)),url:externalInputSchema.shape.url.transform(s=>new URL(s).href),sourceNote:z.string().max(500).refine(noControls),methodVersionId:uuid.optional()})
export const assignmentInputSchema=z.strictObject({clientRequestId:uuid,schedule:scheduleInput,source:z.discriminatedUnion('kind',[builtInInput,externalSource])}).refine(a=>a.source.kind==='BUILT_IN'||a.schedule.mode==='single')
export type AssignmentInput=z.infer<typeof assignmentInputSchema>
const catalogAssignmentInputSchema=z.strictObject({clientRequestId:uuid,schedule:singleSchedule,source:z.strictObject({kind:z.literal('EXTERNAL'),catalogVersionId:uuid,methodVersionId:uuid.optional()})})
export const assignmentCreateInputSchema=z.union([assignmentInputSchema,catalogAssignmentInputSchema])
export type AssignmentCreateInput=z.infer<typeof assignmentCreateInputSchema>
const builtInSummary=z.strictObject({kind:z.literal('BUILT_IN'),versionId:uuid,versionNumber:z.int().positive(),title})
const pair=(s:{methodVersionId?:string;externalCompleted?:boolean})=>(s.methodVersionId!==undefined)===(s.externalCompleted!==undefined)
const externalSummary=z.strictObject({kind:z.literal('EXTERNAL'),title,methodVersionId:uuid.optional(),externalCompleted:z.boolean().optional()}).refine(pair)
const psychExternalSource=externalSource.extend({externalCompleted:z.boolean().optional(),catalogVersionId:uuid.optional()}).refine(pair)
const blockedPsychExternalSource=z.strictObject({kind:z.literal('EXTERNAL'),title,sourceNote:z.string().max(500).refine(noControls),catalogVersionId:uuid.optional(),methodVersionId:uuid.optional(),externalCompleted:z.boolean().optional(),linkStatus:z.literal('BLOCKED')}).refine(pair)
const psychSource=z.union([builtInSummary.extend({
 resultVisibility:visibility,
 templateKind:z.enum(['SCORED','UNSCORED']).optional(),
 continuationUsed:z.boolean().optional(),
}),psychExternalSource,blockedPsychExternalSource])
const base={id:uuid,schedule:scheduleSchema,createdAt:stamp}
export const psychSchema=z.strictObject({...base,cardId:uuid,protocolVersionId:uuid,stageId:uuid,source:psychSource}).refine(({source,schedule})=>{
 if(source.kind==='EXTERNAL')return schedule.mode==='single'
 if(source.templateKind===undefined&&source.continuationUsed===undefined)return true
 return schedule.mode!=='single'&&schedule.availability==='COMPLETED'&&source.continuationUsed!==undefined&&availableVisibility(source.templateKind,source.resultVisibility)
})
export const clientScheduleSchema=z.strictObject({mode:z.enum(['single','calendar','afterCompletion']),availability:z.enum(['NOT_YET_OPEN','AVAILABLE_EARLY','AVAILABLE','WAITING','CLOSED']),nextOccurrenceId:uuid.nullable(),nextPlannedDate:civil.nullable(),nextOpensOn:civil.nullable(),submittedAt:stamp.nullable()}).refine(s=>{
 if(s.submittedAt!==null&&(s.mode!=='single'||s.availability!=='CLOSED'))return false
 const inactive=s.availability==='WAITING'||s.availability==='CLOSED'
 return inactive?s.nextOccurrenceId===null&&s.nextPlannedDate===null&&s.nextOpensOn===null:s.nextPlannedDate!==null&&s.nextOpensOn!==null&&s.nextOpensOn<=s.nextPlannedDate&&(s.mode==='single'?s.nextOccurrenceId===null:s.nextOccurrenceId!==null)
})
export type ClientAssignmentSchedule=z.infer<typeof clientScheduleSchema>
export const clientSchema=z.strictObject({...base,schedule:clientScheduleSchema,source:z.discriminatedUnion('kind',[builtInSummary,externalSummary])}).refine(a=>a.source.kind==='BUILT_IN'||a.schedule.mode==='single')
const text=(n:number)=>z.string().max(n).refine(s=>!s.includes('\u0000'))
const questionBase={id:uuid,prompt:text(500).refine(s=>s.trim().length>0),required:z.boolean()}
const bound=z.int().min(-1000000).max(1000000).nullable()
export const assignmentQuestionSchema=z.discriminatedUnion('type',[
 z.strictObject({...questionBase,type:z.literal('TEXT')}),
 z.strictObject({...questionBase,type:z.literal('SINGLE_CHOICE'),options:z.array(text(200).refine(s=>s.trim().length>0)).min(2).max(20).refine(a=>new Set(a.map(s=>s.trim())).size===a.length)}),
 z.strictObject({...questionBase,type:z.literal('NUMBER'),min:bound,max:bound}).refine(q=>q.min===null||q.max===null||q.min<=q.max),
])
export const builtInAssignmentContentSchema=z.strictObject({kind:z.literal('BUILT_IN'),title,instructions:text(2000),questions:z.array(assignmentQuestionSchema).min(1).max(60).refine(q=>new Set(q.map(x=>x.id)).size===q.length)})
export type AssignmentQuestion=z.infer<typeof assignmentQuestionSchema>
export type BuiltInAssignmentContent=z.infer<typeof builtInAssignmentContentSchema>
const contentSchema=z.union([
 builtInAssignmentContentSchema,
 z.strictObject({kind:z.literal('EXTERNAL'),title,url:externalInputSchema.shape.url}),
 z.strictObject({kind:z.literal('EXTERNAL'),title,linkStatus:z.literal('BLOCKED')}),
])
export const clientDetailSchema=clientSchema.safeExtend({content:contentSchema}).refine(a=>a.source.kind===a.content.kind&&a.source.title===a.content.title&&a.schedule.mode==='single'&&a.schedule.availability!=='NOT_YET_OPEN'&&a.schedule.availability!=='WAITING'&&(a.schedule.availability!=='CLOSED'||a.schedule.submittedAt!==null||a.source.kind==='EXTERNAL'&&a.source.externalCompleted===true))
export type PsychAssignment=z.infer<typeof psychSchema>
export type ClientAssignment=z.infer<typeof clientSchema>
export type ClientAssignmentDetail=z.infer<typeof clientDetailSchema>
export type AssignmentSchedule=z.infer<typeof scheduleSchema>
