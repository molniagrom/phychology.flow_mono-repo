import {z} from 'zod'
const text=z.string().max(500).refine(s=>!/[\p{Cc}\p{Cf}]/u.test(s.replace(/[\t\n\r]/g,""))).nullable()
const percent=z.int().min(0).max(100).nullable()
const consultation=z.union([percent,z.literal('NOT_APPLICABLE')])
export const intakeAnswersSchema=z.strictObject({q1:text,q2:percent,q3:percent,q4:consultation,q5:consultation,q6:percent,q7:text,q8:z.tuple([text,text,text])}).refine(a=>(a.q4==='NOT_APPLICABLE')===(a.q5==='NOT_APPLICABLE'))
export type IntakeAnswers=z.infer<typeof intakeAnswersSchema>
export const emptyIntake=():IntakeAnswers=>({q1:null,q2:null,q3:null,q4:null,q5:null,q6:null,q7:null,q8:[null,null,null]})
export function isIntakeComplete(a:IntakeAnswers){
 return intakeAnswersSchema.safeParse(a).success&&!!a.q1?.trim()&&a.q2!==null&&a.q3!==null&&a.q4!==null&&a.q5!==null&&a.q6!==null&&!!a.q7?.trim()&&a.q8.every(v=>!!v?.trim())
}
const version=z.literal(1),revision=z.int().min(0).max(2147483647),position=z.int().min(1).max(8)
const status=z.enum(['NOT_STARTED','DRAFT','SUBMITTED'])
export const clientIntakeSchema=z.strictObject({schemaVersion:version,status,revision,position,answers:intakeAnswersSchema,submittedAt:z.iso.datetime().nullable()}).refine(d=>
 d.status==='NOT_STARTED'?d.revision===0&&d.position===1&&d.submittedAt===null&&sameIntake(d.answers,emptyIntake()):
 d.status==='DRAFT'?d.revision>0&&d.submittedAt===null:d.revision>0&&d.submittedAt!==null&&isIntakeComplete(d.answers))
export const ownerIntakeSchema=z.strictObject({schemaVersion:version,status,answers:intakeAnswersSchema.nullable(),submittedAt:z.iso.datetime().nullable()}).refine(d=>d.status==='SUBMITTED'?d.submittedAt!==null&&d.answers!==null&&isIntakeComplete(d.answers):d.submittedAt===null&&d.answers===null)
export const intakeSaveSchema=z.strictObject({schemaVersion:version,expectedRevision:revision.max(2147483646),position,answers:intakeAnswersSchema})
export const intakeSubmitSchema=z.strictObject({schemaVersion:version,expectedRevision:revision.max(2147483646)})
export type ClientIntake=z.infer<typeof clientIntakeSchema>
export type OwnerIntake=z.infer<typeof ownerIntakeSchema>
export type IntakeSave=z.infer<typeof intakeSaveSchema>
export function sameIntake(a:IntakeAnswers,b:IntakeAnswers){
 return a.q1===b.q1&&a.q2===b.q2&&a.q3===b.q3&&a.q4===b.q4&&a.q5===b.q5&&a.q6===b.q6&&a.q7===b.q7&&a.q8.every((value,i)=>value===b.q8[i])
}
