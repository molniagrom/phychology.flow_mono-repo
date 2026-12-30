import {z} from 'zod'
import {questionSchema,publicationContent} from '../test-templates/test-template.schemas.js'
import {answersSchema} from '../test-attempts/attempt.schemas.js'

const id=z.uuid().transform(value=>value.toLowerCase())
const termBase={questionId:id,reverse:z.boolean(),coefficientMilli:z.number().int().min(1).max(100_000)}
const term=z.discriminatedUnion('kind',[
  z.strictObject({...termBase,kind:z.literal('NUMBER')}),
  z.strictObject({...termBase,kind:z.literal('SINGLE_CHOICE'),pointsMilli:z.array(z.number().int().min(-1_000_000).max(1_000_000)).min(2).max(20)}),
])
const scale=z.strictObject({
  id,aggregation:z.enum(['SUM','PERCENT']),
  terms:z.array(term).min(1).max(60).refine(terms=>new Set(terms.map(item=>item.questionId)).size===terms.length),
})
export const scoringPlanSchema=z.strictObject({
  schemaVersion:z.literal(1),templateVersionId:id,
  scales:z.array(scale).min(1).max(10).refine(scales=>new Set(scales.map(item=>item.id)).size===scales.length),
})
export type ScoringPlan=z.output<typeof scoringPlanSchema>
const inputSchema=z.strictObject({
  templateVersionId:id,
  questions:z.array(questionSchema).min(1).max(60),
  answers:answersSchema,
  plan:scoringPlanSchema.nullable(),
})
type ScoringErrorCode='INVALID_INPUT'|'VERSION_MISMATCH'|'INVALID_PLAN'|'INVALID_ANSWERS'|'PAYLOAD_TOO_LARGE'
export class ScoringError extends Error{
  constructor(public readonly code:ScoringErrorCode){super(code)}
}
type ScaleResult={
  scaleId:string;aggregation:'SUM'|'PERCENT'
}&({status:'INCOMPLETE';value:null;missingQuestionIds:string[]}|{status:'COMPLETE';value:string;missingQuestionIds:[]})
export type ScoringResult={kind:'UNSCORED';scales:[]}|{kind:'SCORED';scales:ScaleResult[]}

// A rational is normalized with positive denominator. Decimal NUMBERS are
// interpreted as their canonical JS Number.toString() decimal, not binary bits.
type Rational={n:bigint;d:bigint}
const gcd=(left:bigint,right:bigint):bigint=>{
  let a=left<0n?-left:left,b=right<0n?-right:right
  while(b!==0n){const r=a%b;a=b;b=r}
  return a
}
function ratio(n:bigint,d=1n):Rational{
  if(d===0n)throw new ScoringError('INVALID_PLAN')
  if(d<0n){n=-n;d=-d}
  const divisor=gcd(n,d)
  return {n:n/divisor,d:d/divisor}
}
const add=(a:Rational,b:Rational)=>ratio(a.n*b.d+b.n*a.d,a.d*b.d)
const subtract=(a:Rational,b:Rational)=>ratio(a.n*b.d-b.n*a.d,a.d*b.d)
const multiply=(a:Rational,b:Rational)=>ratio(a.n*b.n,a.d*b.d)
const divide=(a:Rational,b:Rational)=>ratio(a.n*b.d,a.d*b.n)
const milli=(value:number)=>ratio(BigInt(value),1000n)
function decimal(value:number):Rational{
  if(!Number.isFinite(value))throw new ScoringError('INVALID_ANSWERS')
  const match=/^(-?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/.exec(value.toString())
  if(!match)throw new ScoringError('INVALID_ANSWERS')
  const [,sign,whole,fraction='',exponent='0']=match
  const places=fraction.length-Number(exponent)
  const magnitude=BigInt(whole+fraction),numerator=sign==='-'?-magnitude:magnitude
  return places>=0?ratio(numerator,10n**BigInt(places)):ratio(numerator*10n**BigInt(-places))
}
function roundTwo(value:Rational):string{
  const absolute=value.n<0n?-value.n:value.n
  const scaled=absolute*100n
  const rounded=scaled/value.d+(2n*(scaled%value.d)>=value.d?1n:0n)
  const prefix=value.n<0n&&rounded!==0n?'-':''
  return prefix+(rounded/100n).toString()+'.'+(rounded%100n).toString().padStart(2,'0')
}
function ensureBounded(input:unknown){
  let serialized:string|undefined
  try{serialized=JSON.stringify(input)}catch{throw new ScoringError('INVALID_INPUT')}
  if(serialized===undefined)throw new ScoringError('INVALID_INPUT')
  if(Buffer.byteLength(serialized,'utf8')>256*1024)throw new ScoringError('PAYLOAD_TOO_LARGE')
}

/**
 * Pure synthetic scoring kernel, not an enabled clinical feature.
 * No database, side effects, custom code or external method keys.
 * Plan v1: SUM = weighted points; PERCENT = position in achievable weighted
 * [min,max], not fraction of max or percent correct. No intermediate rounding.
 * A scored omission leaves only its owning scale incomplete, without imputing 0.
 */
export function evaluateScoringPlan(input:unknown):ScoringResult{
  ensureBounded(input)
  const parsed=inputSchema.safeParse(input)
  if(!parsed.success)throw new ScoringError('INVALID_INPUT')
  const {templateVersionId,questions,answers,plan}=parsed.data
  // The pinned question set must satisfy the same publication rules as the catalog.
  const content=publicationContent({title:'Synthetic scoring input',author:'',instructions:'',questions})
  if(!content)throw new ScoringError('INVALID_INPUT')
  const pinned=new Map(content.questions.map(question=>[question.id,question]))
  const byId=new Map(answers.map(answer=>[answer.questionId,answer]))
  for(const answer of answers){
    const question=pinned.get(answer.questionId)
    if(!question||question.type!==answer.type)throw new ScoringError('INVALID_ANSWERS')
    if(answer.type==='SINGLE_CHOICE'&&question.type==='SINGLE_CHOICE'&&answer.value>=question.options.length)
      throw new ScoringError('INVALID_ANSWERS')
    if(answer.type==='NUMBER'&&question.type==='NUMBER'&&
      ((question.min!==null&&answer.value<question.min)||(question.max!==null&&answer.value>question.max)))
      throw new ScoringError('INVALID_ANSWERS')
  }
  if(plan===null)return {kind:'UNSCORED',scales:[]}
  if(plan.templateVersionId!==templateVersionId)throw new ScoringError('VERSION_MISMATCH')

  const scales:ScaleResult[]=plan.scales.map(definition=>{
    let sum=ratio(0n),minSum=ratio(0n),maxSum=ratio(0n)
    const missingQuestionIds:string[]=[]
    for(const rule of definition.terms){
      const question=pinned.get(rule.questionId)
      if(!question||question.type!==rule.kind)throw new ScoringError('INVALID_PLAN')
      const answer=byId.get(rule.questionId)
      let min:Rational,max:Rational,raw:Rational|null=null
      if(rule.kind==='NUMBER'&&question.type==='NUMBER'){
        if(question.min===null||question.max===null||question.min>question.max)throw new ScoringError('INVALID_PLAN')
        min=decimal(question.min);max=decimal(question.max)
        if(answer?.type==='NUMBER')raw=decimal(answer.value)
      }else if(rule.kind==='SINGLE_CHOICE'&&question.type==='SINGLE_CHOICE'){
        if(rule.pointsMilli.length!==question.options.length)throw new ScoringError('INVALID_PLAN')
        min=milli(Math.min(...rule.pointsMilli));max=milli(Math.max(...rule.pointsMilli))
        if(answer?.type==='SINGLE_CHOICE')raw=milli(rule.pointsMilli[answer.value])
      }else throw new ScoringError('INVALID_PLAN')
      const coefficient=milli(rule.coefficientMilli)
      minSum=add(minSum,multiply(min,coefficient));maxSum=add(maxSum,multiply(max,coefficient))
      if(raw===null){missingQuestionIds.push(rule.questionId);continue}
      if(rule.reverse)raw=subtract(add(min,max),raw)
      sum=add(sum,multiply(raw,coefficient))
    }
    const span=subtract(maxSum,minSum)
    if(definition.aggregation==='PERCENT'&&span.n<=0n)throw new ScoringError('INVALID_PLAN')
    const common={scaleId:definition.id,aggregation:definition.aggregation}
    if(missingQuestionIds.length)return {...common,status:'INCOMPLETE',value:null,missingQuestionIds}
    const result=definition.aggregation==='SUM'?sum:multiply(divide(subtract(sum,minSum),span),ratio(100n))
    return {...common,status:'COMPLETE',value:roundTwo(result),missingQuestionIds:[]}
  })
  return {kind:'SCORED',scales}
}