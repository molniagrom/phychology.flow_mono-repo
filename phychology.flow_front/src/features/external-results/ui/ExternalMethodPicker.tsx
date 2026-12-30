import {useLayoutEffect} from 'react'
import type {Language} from '@/shared/i18n'
import {externalResultsCopy} from '../model/copy'
import {useExternalMethods} from '../model/useExternalMethods'
import '../../manual-results/ui/manualResults.css'
export function ExternalMethodPicker({actorId,language,value,select,disabled,accessBoundary,onLock}:{actorId:string;language:Language;value:string;select:(id:string)=>void;disabled:boolean;accessBoundary:()=>void;onLock:(locked:boolean)=>void}){
 const copy=externalResultsCopy[language],m=useExternalMethods(actorId,value,select,accessBoundary)
 const blocked=disabled||m.busy||m.uncertain
 useLayoutEffect(()=>{onLock(!!m.editor||m.busy||m.uncertain||!!value&&m.chosen?.versionId!==value);return()=>onLock(false)},[m.editor,m.busy,m.uncertain,m.chosen?.versionId,value,onLock])
 const options=m.data?.items??[]
 return <section className="external-methods">
  <h3>{copy.method}</h3><p className="manual-results-warning">{copy.methodWarning}</p>
  <label className="manual-results-field">{copy.method}<select value={value} disabled={blocked||!!m.editor} onChange={e=>m.choose(e.target.value)}><option value="">{copy.linkOnly}</option>{value&&m.chosen?.versionId!==value&&!options.some(x=>x.versionId===value)&&<option value={value} disabled>{copy.loading}</option>}{m.chosen&&!options.some(x=>x.versionId===m.chosen?.versionId)&&<option value={m.chosen.versionId}>{m.chosen.title} · {copy.version} {m.chosen.versionNumber}</option>}{options.map(x=><option key={x.versionId} value={x.versionId}>{x.title} · {copy.version} {x.versionNumber}</option>)}</select></label>
  {!m.data&&!m.error&&<p role="status">{copy.loading}</p>}
  {m.error&&<p role="alert">{copy.failed} <button type="button" className="button button-outline" disabled={disabled||m.busy} onClick={m.retry}>{copy.retry}</button></p>}
  {m.uncertain&&<p role="alert">{copy.methodUncertain} {m.pendingCreate&&<button type="button" className="button button-outline" disabled={!m.data||m.busy} onClick={()=>void m.retryCreate()}>{copy.retrySame}</button>} <button type="button" className="button button-outline" disabled={!m.data||m.busy} onClick={m.clearUncertain}>{copy.checked}</button></p>}
  {m.data&&<div className="manual-results-actions"><button type="button" className="button button-outline" disabled={blocked||!!m.editor||m.page<=1} onClick={()=>m.changePage(m.page-1)}>{copy.previous}</button><span>{copy.page} {m.page}</span><button type="button" className="button button-outline" disabled={blocked||!!m.editor||m.page>=Math.ceil(m.data.total/20)} onClick={()=>m.changePage(m.page+1)}>{copy.next}</button></div>}
  {!m.editor&&<div className="manual-results-actions"><button type="button" className="button button-outline" disabled={blocked} onClick={()=>m.start('new')}>{copy.newMethod}</button><button type="button" className="button button-outline" disabled={blocked||!m.chosen} onClick={()=>m.start('version')}>{copy.newVersion}</button></div>}
  {m.editor&&<div className="manual-results-form">
   <label className="manual-results-field">{copy.title}<input value={m.title} disabled={blocked||m.confirm} onChange={e=>m.setTitle(e.target.value)} maxLength={200}/></label>
   <div className="external-methods-fields">{m.fields.map((f,i)=><fieldset className="external-methods-field-row" key={f.key}><legend>{copy.field} {i+1}</legend>{(['label','min','max'] as const).map(k=><label className="manual-results-field" key={k}>{copy[k]}<input type="text" inputMode={k==='label'?'text':'decimal'} value={f[k]} disabled={blocked||m.confirm} onChange={e=>{const value=e.target.value;m.setFields(old=>old.map(x=>x.key===f.key?{...x,[k]:value}:x))}}/></label>)}<button type="button" className="button button-outline" disabled={blocked||m.confirm||m.fields.length===1} onClick={()=>m.remove(f.key)}>{copy.remove}</button></fieldset>)}</div>
   <button type="button" className="button button-outline" disabled={blocked||m.confirm||m.fields.length>=10} onClick={m.add}>{copy.add}</button>
   {m.confirm?<div className="manual-results-confirm"><p>{copy.methodWarning}</p><button type="button" className="button button-gold" disabled={blocked||!m.valid} onClick={()=>void m.save()}>{copy.confirmMethod}</button><button type="button" className="button button-outline" disabled={blocked} onClick={()=>m.setConfirm(false)}>{copy.cancel}</button></div>:<><button type="button" className="button button-gold" disabled={blocked||!m.valid} onClick={()=>m.setConfirm(true)}>{copy.reviewMethod}</button><button type="button" className="button button-outline" disabled={blocked} onClick={m.close}>{copy.cancel}</button></>}
  </div>}
 </section>
}