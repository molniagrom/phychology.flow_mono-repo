import {useLayoutEffect,useRef,useState} from 'react'
import type {Language} from '@/shared/i18n'
import type {ExternalResultScope} from '@/entities/external-method'
import {externalResultsCopy} from '../model/copy'
import {useExternalResult} from '../model/useExternalResult'
import '../../manual-results/ui/manualResults.css'
export function ExternalResultPanel({scope,language,close,accessBoundary}:{scope:ExternalResultScope;language:Language;close:()=>void;accessBoundary:()=>void}){
 const copy=externalResultsCopy[language],m=useExternalResult(scope,accessBoundary),heading=useRef<HTMLHeadingElement>(null),[leave,setLeave]=useState(false)
 useLayoutEffect(()=>{heading.current?.focus()},[])
 const busy=m.state==='saving',unknown=m.state==='uncertain',review=m.state==='review'
 return <section className="external-result">
  <div className="manual-results-heading"><h3 tabIndex={-1} ref={heading}>{copy.result}</h3><button type="button" className="button button-outline" disabled={busy||m.checkBusy} onClick={()=>unknown?setLeave(true):close()}>{copy.close}</button></div>
  <p className="manual-results-warning">{copy.warning}</p>
  {m.state==='loading'&&<p role="status">{copy.loading}</p>}
  {m.state==='retired'&&<p role="status">{copy.retired}</p>}
  {m.state==='not-open'&&<p role="status">{copy.notOpen}</p>}
  {m.state==='error'&&<p role="alert">{copy.failed} <button type="button" className="button button-outline" onClick={m.reload}>{copy.retry}</button></p>}
  {m.data&&m.state!=='retired'&&<><p>{m.data.method.title} · {copy.version} {m.data.method.versionNumber}</p>
   {m.state==='ready'&&m.data.record&&<div className="manual-results-history"><p role="status">{copy.completed} · {copy.revision} {m.data.record.revision}</p><p>{copy.actualDate}: {m.data.record.date} · {copy.author}: {m.data.record.authorRole==='CLIENT'?copy.client:copy.psych}</p><p>{m.data.record.protocol.title} · {m.data.record.stage.title}</p><ul>{m.data.record.values.map(v=><li key={v.fieldId}>{v.label}: {v.value??copy.missing}</li>)}</ul>{m.data.canEdit?<button type="button" className="button button-outline" onClick={m.edit}>{copy.correct}</button>:<p>{copy.readOnly}</p>}</div>}
   {m.state==='edit'&&<div className="manual-results-form">
    <label className="manual-results-field">{copy.actualDate}<input type="date" value={m.date} disabled={!!m.data.record} onChange={e=>m.setDate(e.target.value)}/></label>
    <div className="manual-results-scores">{m.data.method.fields.map(f=>{
     const entry=m.entries[f.id]??{raw:'',missing:false}
     return <fieldset key={f.id}><legend>{f.label}</legend><label className="manual-results-field">{copy.range}: {f.min} — {f.max}<input type="text" inputMode="decimal" autoComplete="off" disabled={entry.missing} value={entry.raw} onChange={e=>m.editScore(f.id,{raw:e.target.value,missing:false})}/></label><label className="manual-results-missing"><input type="checkbox" checked={entry.missing} onChange={e=>m.editScore(f.id,{raw:'',missing:e.target.checked})}/>{copy.missing}</label></fieldset>
    })}</div>
    <button type="button" className="button button-gold" disabled={!m.input} onClick={m.review}>{copy.review}</button>{m.data.record&&<button type="button" className="button button-outline" onClick={m.cancel}>{copy.cancel}</button>}
   </div>}
   {m.pending&&(review||busy||unknown)&&<div className="manual-results-confirm">
    <p>{copy.actualDate}: {'date' in m.pending?m.pending.date:m.data.record?.date}</p><ul>{m.pending.values.map(v=><li key={v.fieldId}>{m.data?.method.fields.find(f=>f.id===v.fieldId)?.label}: {v.value??copy.missing}</li>)}</ul>
    {unknown&&<p role="alert">{m.conflict?copy.conflict:copy.uncertain}</p>}
    {unknown&&m.checked&&m.data.record&&<div className="manual-results-history"><p>{copy.completed} · {copy.revision} {m.data.record.revision}</p><ul>{m.data.record.values.map(v=><li key={v.fieldId}>{v.label}: {v.value??copy.missing}</li>)}</ul></div>}
    <div className="manual-results-actions">{unknown?<><button type="button" className="button button-outline" disabled={m.checkBusy} onClick={()=>void m.check()}>{copy.check}</button><button type="button" className="button button-gold" disabled={!m.checked||m.checkBusy} onClick={()=>void m.save()}>{copy.retrySame}</button><button type="button" className="button button-outline" disabled={!m.checked||m.checkBusy} onClick={m.reload}>{copy.cancel}</button></>:<><button type="button" className="button button-gold" disabled={busy} onClick={()=>void m.save()}>{'expectedRevision' in m.pending?copy.confirmCorrection:copy.save}</button><button type="button" className="button button-outline" disabled={busy} onClick={m.cancel}>{copy.cancel}</button></>}</div>
   </div>}
   {leave&&unknown&&<div className="manual-results-confirm"><p>{copy.leaveWarning}</p><button type="button" className="button button-outline" onClick={close}>{copy.leave}</button><button type="button" className="button button-outline" onClick={()=>setLeave(false)}>{copy.cancel}</button></div>}
  </>}
 </section>
}