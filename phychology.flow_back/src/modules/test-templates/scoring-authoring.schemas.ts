import {z} from 'zod'
const id=z.uuid().transform(value=>value.toLowerCase())
const base={questionId:id,reverse:z.boolean(),coefficientMilli:z.number().int().min(1).max(100_000)}
const bound=z.number().int().min(-1_000_000).max(1_000_000)
const point=z.number().int().min(-1_000_000).max(1_000_000)
const terms=z.discriminatedUnion('kind',[
  z.strictObject({...base,kind:z.literal('NUMBER'),min:bound,max:bound}),
  z.strictObject({...base,kind:z.literal('SINGLE_CHOICE'),pointsMilli:z.array(point).min(2).max(20),optionSnapshot:z.array(z.string().min(1).max(200).refine(s=>s.trim()===s&&!s.includes('\u0000'))).min(2).max(20)}),
])
const scales=z.array(z.strictObject({
  id,aggregation:z.enum(['SUM','PERCENT']),terms:z.array(terms).min(1).max(60).refine(items=>new Set(items.map(item=>item.questionId)).size===items.length),
})).min(1).max(10).refine(items=>new Set(items.map(item=>item.id)).size===items.length)
export const draftScoringPlanSchema=z.strictObject({schemaVersion:z.literal(1),scales})
export const publishedScoringPlanSchema=z.strictObject({schemaVersion:z.literal(1),templateVersionId:id,scales})
export type DraftScoringPlan=z.output<typeof draftScoringPlanSchema>
export type PublishedScoringPlan=z.output<typeof publishedScoringPlanSchema>