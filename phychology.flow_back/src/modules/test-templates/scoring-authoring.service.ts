import {evaluateScoringPlan,ScoringError,type ScoringPlan} from '../therapy-domain/scoring.js'
import {draftScoringPlanSchema,publishedScoringPlanSchema,type DraftScoringPlan,type PublishedScoringPlan} from './scoring-authoring.schemas.js'
import type {Question} from './test-template.schemas.js'
import type {Answer} from '../test-attempts/attempt.schemas.js'
const previewVersion='00000000-0000-4000-8000-000000000001'
export function scoringKind(plan:DraftScoringPlan|null){return plan===null?'UNSCORED' as const:'SCORED' as const}
export function bindScoringPlan(plan:DraftScoringPlan|null,versionId:string):PublishedScoringPlan|null{
  return plan===null?null:{...plan,templateVersionId:versionId}
}
export function unbindScoringPlan(raw:unknown,versionId:string):DraftScoringPlan|null{
  if(raw===null)return null
  const parsed=publishedScoringPlanSchema.safeParse(raw)
  if(!parsed.success||parsed.data.templateVersionId!==versionId)throw new ScoringError('INVALID_PLAN')
  return {schemaVersion:1,scales:parsed.data.scales}
}
function enginePlan(plan:DraftScoringPlan|null,versionId:string):ScoringPlan|null{
  if(!plan)return null
  return {schemaVersion:1,templateVersionId:versionId,scales:plan.scales.map(scale=>({...scale,terms:scale.terms.map(rule=>{
    const common={questionId:rule.questionId,reverse:rule.reverse,coefficientMilli:rule.coefficientMilli}
    return rule.kind==='NUMBER'?{...common,kind:'NUMBER' as const}:{...common,kind:'SINGLE_CHOICE' as const,pointsMilli:rule.pointsMilli}
  })}))}
}
/** Compare the authored snapshots against the exact stored question ID, option order and bounds. */
function checkedReferences(raw:unknown,questions:Question[]){
  if(raw===null)return null
  const parsed=draftScoringPlanSchema.safeParse(raw)
  if(!parsed.success)throw new ScoringError('INVALID_PLAN')
  const plan=parsed.data,byId=new Map(questions.map(q=>[q.id,q])),refs=new Set<string>()
  for(const scale of plan.scales)for(const term of scale.terms){
    const question=byId.get(term.questionId)
    if(!question||question.type!==term.kind)throw new ScoringError('INVALID_PLAN')
    if(term.kind==='NUMBER'&&question.type==='NUMBER'){
      if(term.min!==question.min||term.max!==question.max)throw new ScoringError('INVALID_PLAN')
    }else if(term.kind==='SINGLE_CHOICE'&&question.type==='SINGLE_CHOICE'){
      if(JSON.stringify(term.optionSnapshot)!==JSON.stringify(question.options.map(option=>option.trim())))throw new ScoringError('INVALID_PLAN')
    }else throw new ScoringError('INVALID_PLAN')
    refs.add(term.questionId)
  }
  return {plan,refs}
}
export function validateScoringPlan(raw:unknown,questions:Question[]):DraftScoringPlan|null{
  const checked=checkedReferences(raw,questions)
  if(!checked)return null
  const {plan,refs}=checked
  // A draft may contain unrelated incomplete questions. Validate only scored references
  // here; preview/publication separately validates its complete question set.
  evaluateScoringPlan({templateVersionId:previewVersion,questions:questions.filter(q=>refs.has(q.id)),answers:[],plan:enginePlan(plan,previewVersion)})
  return plan
}
/** Only after publication + canonical answer checks. Compare real labels first.
 * The kernel consumes option indices, so omit display text to keep its bounded
 * input independent of prompt length, option labels and private text answers. */
export function scoreSubmission(versionId:string,raw:unknown,questions:Question[],answers:Answer[]){
  const checked=checkedReferences(unbindScoringPlan(raw,versionId),questions)
  if(!checked)throw new ScoringError('INVALID_PLAN')
  const {plan,refs}=checked
  const referenced=questions.filter(q=>refs.has(q.id)).map(q=>q.type==='SINGLE_CHOICE'
    ?{...q,prompt:q.id,options:q.options.map((_,index)=>String(index))}
    :{...q,prompt:q.id})
  const result=evaluateScoringPlan({templateVersionId:versionId,questions:referenced,
    answers:answers.filter(a=>a.type!=='TEXT'&&refs.has(a.questionId)),plan:enginePlan(plan,versionId)})
  if(result.kind!=='SCORED')throw new ScoringError('INVALID_PLAN')
  return {schemaVersion:1 as const,scales:result.scales.map(({scaleId,aggregation,status,value})=>({scaleId,aggregation,status,value}))}
}
export function previewScoringPlan(plan:DraftScoringPlan|null,questions:Question[],answers:unknown){
  return evaluateScoringPlan({templateVersionId:previewVersion,questions,answers,plan:enginePlan(validateScoringPlan(plan,questions),previewVersion)})
}
