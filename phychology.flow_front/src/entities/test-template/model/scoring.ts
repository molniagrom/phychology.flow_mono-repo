import {z} from 'zod'
const id=z.uuid()
const bound=z.int().min(-1000000).max(1000000)
const base={questionId:id,reverse:z.boolean(),coefficientMilli:z.int().min(1).max(100000)}
const termSchema=z.discriminatedUnion('kind',[
 z.strictObject({...base,kind:z.literal('NUMBER'),min:bound,max:bound}).refine(t=>t.min<=t.max),
 z.strictObject({...base,kind:z.literal('SINGLE_CHOICE'),pointsMilli:z.array(bound).min(2).max(20),optionSnapshot:z.array(z.string().min(1).max(200).refine(s=>s===s.trim()&&!s.includes('\u0000'))).min(2).max(20)}).refine(t=>t.pointsMilli.length===t.optionSnapshot.length),
])
const scaleSchema=z.strictObject({id,aggregation:z.enum(['SUM','PERCENT']),terms:z.array(termSchema).min(1).max(60).refine(t=>new Set(t.map(x=>x.questionId)).size===t.length)})
export const scoringPlanSchema=z.strictObject({schemaVersion:z.literal(1),scales:z.array(scaleSchema).min(1).max(10).refine(s=>new Set(s.map(x=>x.id)).size===s.length)})
export const publishedScoringPlanSchema=scoringPlanSchema.extend({templateVersionId:id})
export type ScoringPlan=z.infer<typeof scoringPlanSchema>
export type ScoringTerm=z.infer<typeof termSchema>
export type ScoringScale=z.infer<typeof scaleSchema>
type Question={id:string;type:string;prompt?:string;options?:string[];min?:number|null;max?:number|null}
export function matchesTerm(term:ScoringTerm,q:Question|undefined){
 if(!q||q.id!==term.questionId||q.type!==term.kind||!q.prompt?.trim())return false
 if(term.kind==='NUMBER')return q.min===term.min&&q.max===term.max
 return q.options?.length===term.optionSnapshot.length&&q.options.every((v,i)=>v.trim()===term.optionSnapshot[i])&&new Set(q.options.map(v=>v.trim())).size===q.options.length
}
export function validScoringPlan(plan:ScoringPlan|null|undefined,questions:readonly Question[]){
 if(!plan)return true
 if(!scoringPlanSchema.safeParse(plan).success)return false
 return plan.scales.every(s=>s.terms.every(t=>matchesTerm(t,questions.find(q=>q.id===t.questionId)))&&(s.aggregation==='SUM'||s.terms.some(t=>t.kind==='NUMBER'?t.min<t.max:Math.min(...t.pointsMilli)<Math.max(...t.pointsMilli))))
}
export const syntheticAnswerSchema=z.discriminatedUnion('type',[
 z.strictObject({questionId:id,type:z.literal('NUMBER'),value:z.number().min(-1000000).max(1000000)}),
 z.strictObject({questionId:id,type:z.literal('SINGLE_CHOICE'),value:z.int().min(0).max(19)}),
])
export type SyntheticAnswer=z.infer<typeof syntheticAnswerSchema>
export const syntheticAnswersSchema=z.array(syntheticAnswerSchema).max(60).refine(a=>new Set(a.map(x=>x.questionId)).size===a.length)
const resultBase={scaleId:id,aggregation:z.enum(['SUM','PERCENT'])}
const scaleResult=z.discriminatedUnion('status',[
 z.strictObject({...resultBase,status:z.literal('COMPLETE'),value:z.string().regex(/^-?\d{1,10}\.\d{2}$/),missingQuestionIds:z.tuple([])}),
 z.strictObject({...resultBase,status:z.literal('INCOMPLETE'),value:z.null(),missingQuestionIds:z.array(id).min(1).max(60).refine(ids=>new Set(ids).size===ids.length)}),
])
export const previewResultSchema=z.discriminatedUnion('kind',[z.strictObject({kind:z.literal('UNSCORED'),scales:z.tuple([])}),z.strictObject({kind:z.literal('SCORED'),scales:z.array(scaleResult).min(1).max(10).refine(s=>new Set(s.map(x=>x.scaleId)).size===s.length)})])
export type PreviewResult=z.infer<typeof previewResultSchema>