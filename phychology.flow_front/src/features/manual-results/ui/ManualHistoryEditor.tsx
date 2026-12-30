import {useLayoutEffect,useRef,useState} from 'react'
import type {Language} from '@/shared/i18n'
import {manualResultsCopy} from '../model/copy'
import {useManualHistory} from '../model/useManualHistory'
import './manualResults.css'
export function ManualHistoryEditor({scope,language,close,onSaved,accessBoundary}:{scope:{actorId:string;cardId:string};language:Language;close:()=>void;onSaved:(keep:boolean)=>void;accessBoundary:()=>void}){
 const copy=manualResultsCopy[language],model=useManualHistory(scope,accessBoundary,onSaved),heading=useRef<HTMLHeadingElement>(null),[leave,setLeave]=useState(false)
 const busy=model.phase==='saving',edit=model.phase==='edit',review=model.phase==='confirm',unknown=model.phase==='uncertain'
 useLayoutEffect(()=>{heading.current?.focus()},[])
 const p=model.pending,zone=Intl.DateTimeFormat().resolvedOptions().timeZone
 return <section className="manual-results">
  <div className="manual-results-heading"><h3 tabIndex={-1} ref={heading}>{copy.title}</h3><button type="button" className="button button-outline" disabled={busy} onClick={()=>unknown?setLeave(true):close()}>{copy.close}</button></div>
  <p className="manual-results-warning">{copy.warning}</p>
  {model.phase==='retired'?<p role="status">{copy.retired}</p>:<>
   {model.saved&&<p role="status" className="manual-results-status">{copy.saved}</p>}
   {model.error&&<p role="alert" className="manual-results-error">{model.error==='invalid'?copy.invalid:model.error==='conflict'?copy.conflict:copy.failed}</p>}
   {edit&&<div className="manual-results-form">
    <p>{copy.catalogHint}</p><label className="manual-results-field">{copy.source}<select value={model.source} onChange={e=>model.changeSource(e.target.value==='EXTERNAL'?'EXTERNAL':'BUILT_IN')}><option value="BUILT_IN">{copy.builtIn}</option><option value="EXTERNAL">{copy.external}</option></select></label>
    {!model.catalog&&<p role={model.catalogError?'alert':'status'}>{model.catalogError?copy.failed:copy.loading} {model.catalogError&&<button type="button" className="button button-outline" onClick={model.retryCatalog}>{copy.retry}</button>}</p>}
    {model.catalog&&<>
     <label className="manual-results-field">{model.source==='EXTERNAL'?copy.externalVersion:copy.test}<select value={model.testVersionId} onChange={e=>model.changeTest(e.target.value)}><option value="">{copy.choose}</option>{model.catalog.tests.map(t=><option key={t.versionId} value={t.versionId}>{t.title} · {copy.version} {t.versionNumber}</option>)}</select></label>
     {!model.catalog.tests.length&&<p>{model.source==='EXTERNAL'?copy.noMethods:copy.noTests}</p>}
     <div className="manual-results-actions"><button type="button" className="button button-outline" disabled={model.testPage===1} onClick={()=>model.changeCatalog('test',model.testPage-1)}>{copy.prev}</button><span>{copy.page} {model.testPage}</span><button type="button" className="button button-outline" disabled={model.testPage>=Math.ceil(model.catalog.testTotal/20)} onClick={()=>model.changeCatalog('test',model.testPage+1)}>{copy.next}</button></div>
     <label className="manual-results-field">{copy.protocol}<select value={model.protocolVersionId} onChange={e=>model.changeProtocol(e.target.value)}><option value="">{copy.choose}</option>{model.catalog.protocols.map(t=><option key={t.versionId} value={t.versionId}>{t.title} · {copy.version} {t.versionNumber}</option>)}</select></label>
     {!model.catalog.protocols.length&&<p>{copy.noProtocols}</p>}
     <div className="manual-results-actions"><button type="button" className="button button-outline" disabled={model.protocolPage===1} onClick={()=>model.changeCatalog('protocol',model.protocolPage-1)}>{copy.prev}</button><span>{copy.page} {model.protocolPage}</span><button type="button" className="button button-outline" disabled={model.protocolPage>=Math.ceil(model.catalog.protocolTotal/20)} onClick={()=>model.changeCatalog('protocol',model.protocolPage+1)}>{copy.next}</button></div>
     {model.protocolVersionId&&!model.protocol&&<p role={model.protocolError?'alert':'status'}>{model.protocolError?copy.failed:copy.loading} {model.protocolError&&<button type="button" className="button button-outline" onClick={model.retryProtocol}>{copy.retry}</button>}</p>}
     <label className="manual-results-field">{copy.stage}<select value={model.stageId} disabled={!model.protocol} onChange={e=>model.setStageId(e.target.value)}><option value="">{copy.choose}</option>{model.protocol?.stages.map(s=><option key={s.id} value={s.id}>{s.title}</option>)}</select></label>
    </>}
    <label className="manual-results-field">{copy.date}<input type="date" value={model.date} onChange={e=>model.setDate(e.target.value)}/></label>
    <label className="manual-results-field">{copy.timezone}<input list="manual-history-zones" value={model.timeZone} onChange={e=>model.setTimeZone(e.target.value)}/><datalist id="manual-history-zones">{[...new Set([zone,'UTC','Europe/Chisinau','Europe/Warsaw','Europe/Berlin'])].map(z=><option key={z} value={z}/>)}</datalist></label>
    <label className="manual-results-field">{copy.visibility}<select value={model.visibility} onChange={e=>model.setVisibility(e.target.value==='OWNER_ONLY'?'OWNER_ONLY':e.target.value==='CLIENT_VISIBLE'?'CLIENT_VISIBLE':'')}><option value="">{copy.choose}</option><option value="OWNER_ONLY">{copy.ownerOnly}</option><option value="CLIENT_VISIBLE">{copy.clientVisible}</option></select></label>
    {model.source==='BUILT_IN'&&model.testVersionId&&!model.fields&&<p role={model.fieldError?'alert':'status'}>{model.fieldError?copy.failed:copy.loading} {model.fieldError&&<button type="button" className="button button-outline" onClick={model.retryFields}>{copy.retry}</button>}</p>}
    {model.source==='BUILT_IN'&&model.fields&&<div className="manual-results-scores">{model.fields.scales.map((scale,i)=>{
     const entry=model.entries[scale.scaleId]??{raw:'',missing:false}
     return <fieldset key={scale.scaleId}><legend>{copy.scale} {i+1} · {scale.aggregation==='SUM'?copy.sum:copy.percent}</legend><label className="manual-results-field">{copy.range}: {scale.min} — {scale.max}<input type="text" inputMode="decimal" autoComplete="off" disabled={entry.missing} value={entry.raw} onChange={e=>model.editScore(scale.scaleId,{raw:e.target.value,missing:false})}/></label><label className="manual-results-missing"><input type="checkbox" checked={entry.missing} onChange={e=>model.editScore(scale.scaleId,{raw:'',missing:e.target.checked})}/>{copy.missing}</label></fieldset>
    })}</div>}
    {model.selectedMethod&&<div className="manual-results-scores">{model.selectedMethod.fields.map(field=>{
     const entry=model.entries[field.id]??{raw:'',missing:false}
     return <fieldset key={field.id}><legend>{field.label}</legend><label className="manual-results-field">{copy.range}: {field.min} — {field.max}<input type="text" inputMode="decimal" autoComplete="off" disabled={entry.missing} value={entry.raw} onChange={e=>model.editScore(field.id,{raw:e.target.value,missing:false})}/></label><label className="manual-results-missing"><input type="checkbox" checked={entry.missing} onChange={e=>model.editScore(field.id,{raw:'',missing:e.target.checked})}/>{copy.missing}</label></fieldset>
    })}</div>}
    <button type="button" className="button button-gold" disabled={!model.input} onClick={model.review}>{copy.confirm}</button>
   </div>}
   {p&&(review||busy||unknown)&&<div className="manual-results-confirm">
    <p>{model.source==='EXTERNAL'?copy.external:copy.builtIn}: {model.selectedTest?.title} · {copy.version} {model.selectedTest?.versionNumber}</p><p>{model.protocol?.title} · {copy.version} {model.protocol?.versionNumber} · {model.protocol?.stages.find(s=>s.id===p.stageId)?.title}</p><p>{p.date} · {p.timeZone} · {p.visibility==='OWNER_ONLY'?copy.ownerOnly:copy.clientVisible}</p><ul>{'values' in p?p.values.map(field=><li key={field.fieldId}>{model.selectedMethod?.fields.find(f=>f.id===field.fieldId)?.label}: {field.value??copy.missing}</li>):p.scales.map((scale,i)=><li key={scale.scaleId}>{copy.scale} {i+1}: {scale.value??copy.missing}</li>)}</ul>
    {unknown&&<p role="alert" className="manual-results-error">{copy.uncertain}</p>}
    <div className="manual-results-actions">
     {unknown?<><button type="button" className="button button-outline" onClick={()=>void model.checkHistory()}>{copy.check}</button><button type="button" className="button button-gold" disabled={!model.checked} onClick={()=>void model.save(false)}>{copy.retrySame}</button></>:<>
      <button type="button" className="button button-gold" disabled={busy} onClick={()=>void model.save(false)}>{copy.save}</button><button type="button" className="button button-outline" disabled={busy} onClick={()=>void model.save(true)}>{copy.saveMore}</button><button type="button" className="button button-outline" disabled={busy} onClick={model.cancelReview}>{copy.cancel}</button>
     </>}
    </div>
   </div>}
   {leave&&unknown&&<div className="manual-results-confirm"><p>{copy.leaveWarning}</p><button type="button" className="button button-outline" onClick={close}>{copy.leave}</button><button type="button" className="button button-outline" onClick={()=>setLeave(false)}>{copy.cancel}</button></div>}
  </>}
 </section>
}