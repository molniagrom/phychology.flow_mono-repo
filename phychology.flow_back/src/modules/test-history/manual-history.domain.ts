import type {Question} from '../test-templates/test-template.schemas.js'
import {scoreSubmission,unbindScoringPlan} from '../test-templates/scoring-authoring.service.js'
import {ScoringError} from '../therapy-domain/scoring.js'
import {resultSnapshot,type ResultSnapshot} from '../test-attempts/result.schemas.js'
type Field={scaleId:string;aggregation:'SUM'|'PERCENT';min:string;max:string}
function roundMicro(value:bigint){
  const positive=value<0n?-value:value
  const cents=(positive+5000n)/10000n
  return (value<0n&&cents!==0n?'-':'')+(cents/100n).toString()+'.'+(cents%100n).toString().padStart(2,'0')
}
/** Author's explicit version rules define a theoretical inclusive range, not a
 * clinical interpretation or a claim every value in a discrete scale is attainable. */
export function historicalFields(versionId:string,raw:unknown,questions:Question[]):Field[]{
  scoreSubmission(versionId,raw,questions,[]) // exact option/bounds snapshots + kernel semantics
  const plan=unbindScoringPlan(raw,versionId)
  if(!plan)throw new ScoringError('INVALID_PLAN')
  return plan.scales.map(scale=>{
    let min=0n,max=0n
    for(const rule of scale.terms){
      const lower=rule.kind==='NUMBER'?BigInt(rule.min)*1000n:BigInt(Math.min(...rule.pointsMilli))
      const upper=rule.kind==='NUMBER'?BigInt(rule.max)*1000n:BigInt(Math.max(...rule.pointsMilli))
      min+=lower*BigInt(rule.coefficientMilli);max+=upper*BigInt(rule.coefficientMilli)
    }
    return {scaleId:scale.id,aggregation:scale.aggregation,min:scale.aggregation==='PERCENT'?'0.00':roundMicro(min),max:scale.aggregation==='PERCENT'?'100.00':roundMicro(max)}
  })
}
function cents(value:string){return BigInt(value.replace('.',''))}
export function historicalSnapshot(fields:Field[],input:{scaleId:string;value:string|null}[]):ResultSnapshot|null{
  const byId=new Map(input.map(item=>[item.scaleId,item.value]))
  if(byId.size!==input.length||input.length!==fields.length)return null
  const scales=[]
  for(const field of fields){
    if(!byId.has(field.scaleId))return null
    const value=byId.get(field.scaleId)!
    if(value!==null&&(cents(value)<cents(field.min)||cents(value)>cents(field.max)))return null
    scales.push({scaleId:field.scaleId,aggregation:field.aggregation,status:value===null?'INCOMPLETE':'COMPLETE',value})
  }
  const parsed=resultSnapshot.safeParse({schemaVersion:1,scales})
  return parsed.success?parsed.data:null
}