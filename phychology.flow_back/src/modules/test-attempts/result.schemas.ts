import {z} from 'zod'

const scale={scaleId:z.uuid(),aggregation:z.enum(['SUM','PERCENT'])}
const numericScale=z.discriminatedUnion('status',[
  z.strictObject({...scale,status:z.literal('COMPLETE'),value:z.string().regex(/^-?(?:0|[1-9]\d{0,9})\.\d{2}$/).refine(value=>value!=='-0.00')}),
  z.strictObject({...scale,status:z.literal('INCOMPLETE'),value:z.null()}),
]).refine(item=>item.status==='INCOMPLETE'||item.aggregation==='SUM'||Number(item.value)>=0&&Number(item.value)<=100)
export const resultSnapshot=z.strictObject({
  schemaVersion:z.literal(1),
  scales:z.array(numericScale).min(1).max(10).refine(items=>new Set(items.map(s=>s.scaleId)).size===items.length),
})
export type ResultSnapshot=z.output<typeof resultSnapshot>
export const releaseInput=z.strictObject({})
