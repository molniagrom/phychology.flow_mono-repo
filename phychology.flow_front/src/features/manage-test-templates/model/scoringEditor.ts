import type {ScoringPlan,ScoringTerm,TemplateQuestion} from '../../../entities/test-template/index.ts'
import {matchesTerm} from '../../../entities/test-template/model/scoring.ts'
export function newScale(){return {id:crypto.randomUUID(),aggregation:'SUM' as const,terms:[]}}
export function termForQuestion(q:TemplateQuestion):ScoringTerm|null{
 const base={questionId:q.id,reverse:false,coefficientMilli:1000}
 if(q.type==='NUMBER'&&q.min!==null&&q.max!==null&&q.min<=q.max)return {...base,kind:'NUMBER',min:q.min,max:q.max}
 if(q.type==='SINGLE_CHOICE'&&q.options.length>=2&&q.options.every(o=>o.trim())&&new Set(q.options.map(o=>o.trim())).size===q.options.length)return {...base,kind:'SINGLE_CHOICE',optionSnapshot:q.options.map(o=>o.trim()),pointsMilli:q.options.map(()=>NaN)}
 return null
}
export function invalidateQuestion(plan:ScoringPlan|null|undefined,before:TemplateQuestion,after:TemplateQuestion){
 if(!plan)return plan
 const changed=before.type!==after.type||before.type==='SINGLE_CHOICE'&&after.type==='SINGLE_CHOICE'&&JSON.stringify(before.options)!==JSON.stringify(after.options)||before.type==='NUMBER'&&after.type==='NUMBER'&&(before.min!==after.min||before.max!==after.max)
 if(!changed)return plan
 return {...plan,scales:plan.scales.map(s=>({...s,terms:s.terms.map(t=>t.questionId===before.id?{...t,coefficientMilli:NaN,...(t.kind==='SINGLE_CHOICE'?{pointsMilli:t.pointsMilli.map(()=>NaN)}:{})}:t)}))}
}
export function termCurrent(t:ScoringTerm,questions:TemplateQuestion[]){return matchesTerm(t,questions.find(q=>q.id===t.questionId))}
export function parseMilli(raw:string){
 if(!/^-?\d+(?:[.,]\d{1,3})?$/.test(raw))return NaN
 const sign=raw.startsWith('-')?-1:1
 const [whole,frac='']=raw.replace(/^-/, '').replace(',','.').split('.')
 const value=sign*(Number(whole)*1000+Number(frac.padEnd(3,'0')))
 return Number.isSafeInteger(value)?value:NaN
}
export const displayMilli=(value:number)=>Number.isFinite(value)?String(value/1000):''