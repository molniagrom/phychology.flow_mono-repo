import {z} from 'zod'

// The runtime projection deliberately excludes preview diagnostics and answer keys.
const scale = {scaleId:z.uuid(), aggregation:z.enum(['SUM','PERCENT'])}
const decimal = z.string().regex(/^-?(?:0|[1-9]\d{0,9})\.\d{2}$/).refine(value=>value!=='-0.00')
const resultScale = z.discriminatedUnion('status',[
  z.strictObject({...scale,status:z.literal('COMPLETE'),value:decimal}),
  z.strictObject({...scale,status:z.literal('INCOMPLETE'),value:z.null()}),
]).refine(item=>item.status==='INCOMPLETE'||item.aggregation==='SUM'||Number(item.value)>=0&&Number(item.value)<=100)
const scales = z.array(resultScale).min(1).max(10).refine(items=>new Set(items.map(item=>item.scaleId)).size===items.length)
const unscored = z.strictObject({status:z.literal('UNSCORED')})
const scored = z.strictObject({status:z.literal('SCORED'),scales})
export const clientResultSchema = z.discriminatedUnion('status',[
  z.strictObject({status:z.literal('AWAITING_REVIEW')}), unscored, scored,
])
export const psychResultSchema = z.discriminatedUnion('status',[
  unscored, scored.extend({released:z.boolean()}),
])
export const releaseSchema = z.strictObject({released:z.literal(true)})
export type AttemptResult = z.infer<typeof clientResultSchema>|z.infer<typeof psychResultSchema>
