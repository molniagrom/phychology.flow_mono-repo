import {z} from 'zod'

export const attemptId=z.uuid().transform(value=>value.toLowerCase())
export const attemptRevision=z.number().int().min(1).max(2147483647)
const base={questionId:attemptId}
const answerText=z.string().max(2000)
  .refine(value=>!/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/.test(value))
  .transform(value=>value.trim()).pipe(z.string().min(1))
export const answerSchema=z.discriminatedUnion('type',[
  z.strictObject({...base,type:z.literal('TEXT'),value:answerText}),
  z.strictObject({...base,type:z.literal('SINGLE_CHOICE'),value:z.number().int().min(0).max(19)}),
  z.strictObject({...base,type:z.literal('NUMBER'),value:z.number().min(-1000000).max(1000000).refine(Number.isFinite).transform(value=>value===0?0:value)}),
])
export const answersSchema=z.array(answerSchema).max(60).refine(items=>new Set(items.map(item=>item.questionId)).size===items.length)
export const attemptStart=z.strictObject({})
export const attemptSave=z.strictObject({expectedRevision:attemptRevision,position:z.number().int().min(0).max(59),answers:answersSchema})
export const attemptSubmit=z.strictObject({expectedRevision:attemptRevision})
export type Answer=z.output<typeof answerSchema>
export type AttemptSave=z.output<typeof attemptSave>