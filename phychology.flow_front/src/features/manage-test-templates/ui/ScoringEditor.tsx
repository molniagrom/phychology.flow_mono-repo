import {useState} from 'react'
import type {ScoringPlan,ScoringScale,ScoringTerm,TemplateQuestion} from '@/entities/test-template'
import {displayMilli,newScale,parseMilli,termCurrent,termForQuestion} from '../model/scoringEditor'
import type {TemplateCopy} from '../model/templateCopy'
function MilliInput({value,disabled,change}:{value:number;disabled:boolean;change:(value:number)=>void}){
 const [raw,setRaw]=useState<string|null>(null)
 return <input type="text" inputMode="decimal" autoComplete="off" value={raw??displayMilli(value)} disabled={disabled}
  onChange={e=>{const text=e.currentTarget.value;setRaw(text);change(parseMilli(text))}} onBlur={()=>setRaw(null)}/>
}
export function ScoringEditor({plan,questions,copy,busy,change}:{plan:ScoringPlan|null;questions:TemplateQuestion[];copy:TemplateCopy;busy:boolean;change:(plan:ScoringPlan|null)=>void}){
 function patch(id:string,fn:(s:ScoringScale)=>ScoringScale){if(plan)change({...plan,scales:plan.scales.map(s=>s.id===id?fn(s):s)})}
 function term(id:string,qid:string,fn:(t:ScoringTerm)=>ScoringTerm){patch(id,s=>({...s,terms:s.terms.map(t=>t.questionId===qid?fn(t):t)}))}
 return <section className="test-templates-scoring">
  <h3>{copy.scoring}</h3><p className="test-templates-muted">{copy.scoringNotice}</p>
  {!plan?<button className="button button-outline" type="button" disabled={busy} onClick={()=>change({schemaVersion:1,scales:[newScale()]})}>{copy.enableScoring}</button>:<>
   <button className="button button-outline" type="button" disabled={busy} onClick={()=>{if(window.confirm(copy.clearScoringConfirm))change(null)}}>{copy.clearScoring}</button>
   {plan.scales.map((scale,i)=><fieldset className="test-templates-scale" key={scale.id}>
    <legend>{copy.scale} {i+1}</legend>
    <label className="test-templates-field">{copy.aggregation}<select value={scale.aggregation} disabled={busy} onChange={e=>{const aggregation=e.target.value==='PERCENT'?'PERCENT':'SUM';patch(scale.id,s=>({...s,aggregation}))}}><option value="SUM">{copy.sum}</option><option value="PERCENT">{copy.percent}</option></select></label>
    <p className="test-templates-muted">{copy.percentHint}</p>
    {scale.terms.map(t=>{
     const q=questions.find(q=>q.id===t.questionId),current=termCurrent(t,questions),replacement=q&&termForQuestion(q)
     return <fieldset className="test-templates-score-term" key={t.questionId}>
      <legend>{q?questions.indexOf(q)+1+'. '+q.prompt:copy.removedQuestion}</legend>
      {!current&&<p role="alert">{copy.staleRule}</p>}
      <label className="test-templates-field">{copy.coefficient}<MilliInput value={t.coefficientMilli} disabled={busy||!current} change={coefficientMilli=>term(scale.id,t.questionId,x=>({...x,coefficientMilli}))}/></label>
      <label className="test-templates-check"><input type="checkbox" checked={t.reverse} disabled={busy||!current} onChange={e=>{const reverse=e.currentTarget.checked;term(scale.id,t.questionId,x=>({...x,reverse}))}}/>{copy.reverse}</label>
      {t.kind==='NUMBER'&&<p>{copy.min}: {t.min} · {copy.max}: {t.max}</p>}
      {t.kind==='SINGLE_CHOICE'&&<div className="test-templates-score-grid">{t.optionSnapshot.map((label,j)=><label className="test-templates-field" key={j}>{j+1}. {label} · {copy.points}<MilliInput value={t.pointsMilli[j]} disabled={busy||!current} change={value=>term(scale.id,t.questionId,x=>x.kind==='SINGLE_CHOICE'?{...x,pointsMilli:x.pointsMilli.map((v,k)=>k===j?value:v)}:x)}/></label>)}</div>}
      {!current&&replacement&&<button type="button" disabled={busy} className="button button-outline" onClick={()=>term(scale.id,t.questionId,()=>replacement)}>{copy.rebuildRule}</button>}
      <button type="button" disabled={busy} className="button button-outline" onClick={()=>patch(scale.id,s=>({...s,terms:s.terms.filter(x=>x.questionId!==t.questionId)}))}>{copy.removeRule}</button>
     </fieldset>
    })}
    <label className="test-templates-field">{copy.addRule}<select value="" disabled={busy} onChange={e=>{const q=questions.find(q=>q.id===e.target.value),t=q&&termForQuestion(q);if(t)patch(scale.id,s=>({...s,terms:[...s.terms,t]}))}}><option value="">{copy.addRule}</option>{questions.filter(q=>!scale.terms.some(t=>t.questionId===q.id)&&termForQuestion(q)).map(q=><option key={q.id} value={q.id}>{questions.indexOf(q)+1}. {q.prompt}</option>)}</select></label>
    <button type="button" disabled={busy} className="button button-outline" onClick={()=>change({...plan,scales:plan.scales.filter(s=>s.id!==scale.id)})}>{copy.removeScale}</button>
   </fieldset>)}
   <button type="button" disabled={busy||plan.scales.length>=10} className="button button-outline" onClick={()=>change({...plan,scales:[...plan.scales,newScale()]})}>{copy.addScale}</button>
  </>}
 </section>
}