import {z} from 'zod'
import {externalInputSchema} from '../../test-template/index.ts'

const uuid=z.uuid(),stamp=z.iso.datetime(),civil=z.iso.date().refine(s=>!s.startsWith('0000-'))
export const ASSIGNMENT_LIMIT=20
const title=z.string().min(1).max(200).refine(s=>s===s.trim()&&!s.includes('\u0000'))
const normalizeZone=(s:string)=>{if(s!=='UTC'&&!/^[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+){1,3}$/.test(s))return null;try{return new Intl.DateTimeFormat('en-US',{timeZone:s}).resolvedOptions().timeZone??null}catch{return null}}
const timeZone=z.string().max(128).refine(s=>normalizeZone(s)!==null).transform(s=>normalizeZone(s)!)
const scheduleInput=z.strictObject({mode:z.literal('single'),firstDate:civil,timeZone,earlyOpeningDays:z.int().min(0).max(30),total:z.literal(1)})
const scheduleSchema=scheduleInput.extend({opensOn:civil,availability:z.enum(['NOT_YET_OPEN','AVAILABLE_EARLY','AVAILABLE'])})
 .refine(s=>Date.parse(s.firstDate+'T00:00:00Z')-Date.parse(s.opensOn+'T00:00:00Z')===s.earlyOpeningDays*86400000)
const visibility=z.enum(['FULL','AFTER_REVIEW'])
const builtInInput=z.strictObject({kind:z.literal('BUILT_IN'),versionId:uuid,resultVisibility:visibility})
const noControls=(s:string)=>[...s].every(ch=>{const n=ch.charCodeAt(0);return n>31&&(n<127||n>159)})
const externalSource=z.strictObject({kind:z.literal('EXTERNAL'),title:z.string().max(200).refine(noControls).transform(s=>s.trim()).pipe(z.string().min(1)),url:externalInputSchema.shape.url.transform(s=>new URL(s).href),sourceNote:z.string().max(500).refine(noControls)})
export const assignmentInputSchema=z.strictObject({clientRequestId:uuid,schedule:scheduleInput,source:z.discriminatedUnion('kind',[builtInInput,externalSource])})
export type AssignmentInput=z.infer<typeof assignmentInputSchema>
const builtInSummary=z.strictObject({kind:z.literal('BUILT_IN'),versionId:uuid,versionNumber:z.int().positive(),title})
const externalSummary=z.strictObject({kind:z.literal('EXTERNAL'),title})
const psychSource=z.discriminatedUnion('kind',[builtInSummary.extend({resultVisibility:visibility}),externalSource])
const base={id:uuid,schedule:scheduleSchema,createdAt:stamp}
export const psychSchema=z.strictObject({...base,cardId:uuid,protocolVersionId:uuid,stageId:uuid,source:psychSource})
export const clientSchema=z.strictObject({...base,source:z.discriminatedUnion('kind',[builtInSummary,externalSummary])})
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
const contentSchema=z.discriminatedUnion('kind',[
 builtInAssignmentContentSchema,
 z.strictObject({kind:z.literal('EXTERNAL'),title,url:externalInputSchema.shape.url}),
])
export const clientDetailSchema=clientSchema.extend({content:contentSchema}).refine(a=>a.source.kind===a.content.kind&&a.source.title===a.content.title&&a.schedule.availability!=='NOT_YET_OPEN')
export type PsychAssignment=z.infer<typeof psychSchema>
export type ClientAssignment=z.infer<typeof clientSchema>
export type ClientAssignmentDetail=z.infer<typeof clientDetailSchema>
export type AssignmentSchedule=z.infer<typeof scheduleSchema>
