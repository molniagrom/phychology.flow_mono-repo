import {z} from 'zod'
const text=z.string().max(500).refine(s=>!/[\p{Cf}\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u.test(s)).nullable()
const percent=z.number().int().min(0).max(100)
const consultation=z.union([percent,z.literal('NOT_APPLICABLE')]).nullable()
export const intakeAnswers=z.strictObject({q1:text,q2:percent.nullable(),q3:percent.nullable(),q4:consultation,q5:consultation,q6:percent.nullable(),q7:text,q8:z.tuple([text,text,text])}).refine(a=>(a.q4==='NOT_APPLICABLE')===(a.q5==='NOT_APPLICABLE'))
export type IntakeAnswers=z.output<typeof intakeAnswers>
export const emptyAnswers=():IntakeAnswers=>({q1:null,q2:null,q3:null,q4:null,q5:null,q6:null,q7:null,q8:[null,null,null]})
const revision=z.number().int().min(0).max(2147483646)
export const intakePatch=z.strictObject({schemaVersion:z.literal(1),expectedRevision:revision,position:z.number().int().min(1).max(8),answers:intakeAnswers})
export const intakeSubmit=z.strictObject({schemaVersion:z.literal(1),expectedRevision:revision})
export type IntakePatch=z.output<typeof intakePatch>
export function completedAnswers(answers:IntakeAnswers):IntakeAnswers|null{
  const q1=answers.q1?.trim(),q7=answers.q7?.trim(),q8=answers.q8.map(v=>v?.trim())
  if(!q1||!q7||q8.some(v=>!v)||answers.q2===null||answers.q3===null||answers.q4===null||answers.q5===null||answers.q6===null
    ||(answers.q4==='NOT_APPLICABLE')!==(answers.q5==='NOT_APPLICABLE'))return null
  return {...answers,q1,q7,q8:[q8[0]!,q8[1]!,q8[2]!]}
}
