import {z} from 'zod'
import {builtInAssignmentContentSchema,type AssignmentQuestion} from '../../assignment/index.ts'

const uuid=z.uuid(),date=z.iso.datetime()
const revision=z.int().min(1).max(2147483647)
const position=z.int().min(0).max(59)
export const allowedText=(s:string)=>[...s].every(ch=>{const n=ch.charCodeAt(0);return n===9||n===10||n>31&&(n<127||n>159)})
const answerSchema=z.discriminatedUnion('type',[
 z.strictObject({questionId:uuid,type:z.literal('TEXT'),value:z.string().min(1).max(2000).refine(s=>s===s.trim()&&allowedText(s))}),
 z.strictObject({questionId:uuid,type:z.literal('SINGLE_CHOICE'),value:z.int().min(0).max(19)}),
 z.strictObject({questionId:uuid,type:z.literal('NUMBER'),value:z.number().min(-1000000).max(1000000)}),
])
export type AttemptAnswer=z.infer<typeof answerSchema>
const answers=z.array(answerSchema).max(60).refine(a=>new Set(a.map(x=>x.questionId)).size===a.length)
const common={id:uuid,assignmentId:uuid,revision,startedAt:date,updatedAt:date}
const draftSchema=z.strictObject({...common,status:z.literal('DRAFT'),position,submittedAt:z.null(),answers})
const submittedSchema=z.strictObject({...common,status:z.literal('SUBMITTED'),position,submittedAt:date,answers:z.tuple([])})
const slotFields={occurrenceId:uuid,slotNo:z.int().min(1).max(60)}
export const clientAttemptSchema=z.discriminatedUnion('status',[draftSchema,submittedSchema])
export const recurringAttemptSchema=z.discriminatedUnion('status',[draftSchema.extend({occurrenceId:uuid}),submittedSchema.extend({occurrenceId:uuid})])
export type ClientAttempt=z.infer<typeof clientAttemptSchema>|z.infer<typeof recurringAttemptSchema>
export const psychSubmittedSchema=z.strictObject({...common,status:z.literal('SUBMITTED'),submittedAt:date,answers,content:builtInAssignmentContentSchema.omit({kind:true})})
export const recurringPsychSubmittedSchema=psychSubmittedSchema.extend(slotFields)
export type PsychSubmittedAttempt=z.infer<typeof psychSubmittedSchema>|z.infer<typeof recurringPsychSubmittedSchema>
export const saveAttemptSchema=z.strictObject({expectedRevision:revision,position,answers}).refine(a=>new TextEncoder().encode(JSON.stringify(a)).byteLength<=256*1024)
export type SaveAttemptInput=z.infer<typeof saveAttemptSchema>
export const submitAttemptSchema=z.strictObject({expectedRevision:revision})
export function sameAnswers(a:readonly AttemptAnswer[],b:readonly AttemptAnswer[]){
 return a.length===b.length&&a.every((answer,i)=>answer.questionId===b[i].questionId&&answer.type===b[i].type&&answer.value===b[i].value)
}
/** Pinned content determines exact answer ownership, order, kind and numeric/choice bounds. */
export function validPinnedAnswers(items:readonly AttemptAnswer[],questions:readonly AssignmentQuestion[]){
 let previous=-1
 for(const a of items){
  const index=questions.findIndex(q=>q.id===a.questionId)
  if(index<=previous)return false
  previous=index
  const q=questions[index]
  if(!q||q.type!==a.type)return false
  if(q.type==='SINGLE_CHOICE'&&a.type==='SINGLE_CHOICE'&&a.value>=q.options.length)return false
  if(q.type==='NUMBER'&&a.type==='NUMBER'&&(q.min!==null&&a.value<q.min||q.max!==null&&a.value>q.max))return false
 }
 return true
}
