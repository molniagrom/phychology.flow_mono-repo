import {useState} from 'react'
import type {Language} from '@/shared/i18n'
import type {CatalogVM} from '../model/recommendationDraft'
import type {RecommendationSource} from '@/entities/stage-transition/model/recommendationSchemas'
import {recommendationCopy,type RecommendationCopy} from '../model/recommendationCopy'

export function RecommendationSourceLabel({source,copy}:{source:RecommendationSource;copy:RecommendationCopy}){
 return <div className="stage-rec-source"><strong>{source.title}</strong>
  <p className="stage-transition-muted">{source.kind==='BUILT_IN'?copy.builtIn:copy.external} · {copy.version} {source.versionNumber}</p>
  {source.kind==='EXTERNAL'&&<><p className="stage-transition-muted">{'url' in source?source.url:copy.blockedLink}</p>{source.sourceNote&&<p className="stage-transition-muted">{source.sourceNote}</p>}</>}
 </div>
}

/** Explicit picker; typing a link does not access the external site. */
export function RecommendationCatalog({catalog,language,disabled=false}:{catalog:CatalogVM;language:Language;disabled?:boolean}){
 const copy=recommendationCopy[language]
 const [selected,setSelected]=useState('')
 const [title,setTitle]=useState('')
 const [url,setUrl]=useState('')
 const [note,setNote]=useState('')
 const [failed,setFailed]=useState(false)
 const item=catalog.status==='ready'?catalog.items.find(x=>x.versionId===selected&&x.kind===catalog.kind):undefined
 const ext=item?.kind==='EXTERNAL'
 const pages=Math.max(1,Math.ceil(catalog.total/20))
 function clear(){setSelected('');setTitle('');setUrl('');setNote('');setFailed(false)}
 return <section className="stage-rec-editor" aria-label={copy.addSource}>
  <h3>{copy.addSource}</h3>
  <label className="stage-rec-field">{copy.chooseSource}<select value={catalog.kind} disabled={disabled} onChange={e=>{clear();catalog.onKindChange(e.currentTarget.value==='EXTERNAL'?'EXTERNAL':'BUILT_IN')}}><option value="BUILT_IN">{copy.builtIn}</option><option value="EXTERNAL">{copy.external}</option></select></label>
  {catalog.status==='loading'&&<p role="status" className="stage-transition-status">{copy.loading}</p>}
  {catalog.status==='error'&&<div className="stage-rec-actions"><p role="alert" className="stage-transition-error">{copy.error}</p><button type="button" className="button button-outline" disabled={disabled} onClick={catalog.onRetry}>{copy.retry}</button></div>}
  {catalog.status==='ready'&&<>
   {catalog.items.length===0?<p className="stage-transition-muted">{copy.noSources}</p>:<>
    <label className="stage-rec-field">{copy.selectVersion}
     <select value={item?.versionId??''} disabled={disabled} onChange={e=>{const id=e.currentTarget.value;clear();setSelected(id);const next=catalog.items.find(x=>x.versionId===id);if(next?.kind==='EXTERNAL')setTitle(next.title)}}>
      <option value="">{copy.selectVersion}</option>
      {catalog.items.map(x=><option key={x.versionId} value={x.versionId}>v{x.versionNumber} · {x.title}</option>)}
     </select>
    </label>
    {item&&<p className="stage-transition-muted">{copy.version} {item.versionNumber} · {item.title}</p>}
    {ext&&<div className="stage-rec-form">
     <label className="stage-rec-field">{copy.title}<input type="text" maxLength={200} value={title} disabled={disabled} onChange={e=>{setTitle(e.currentTarget.value);setFailed(false)}}/></label>
     <label className="stage-rec-field">{copy.url}<input type="url" maxLength={2048} value={url} disabled={disabled} onChange={e=>{setUrl(e.currentTarget.value);setFailed(false)}}/><span className="stage-transition-muted">{copy.sourceHint}</span></label>
     <label className="stage-rec-field">{copy.sourceNote}<input maxLength={500} value={note} disabled={disabled} onChange={e=>{setNote(e.currentTarget.value);setFailed(false)}}/></label>
    </div>}
    {failed&&<p role="alert" className="stage-transition-error">{copy.invalid}</p>}
    <div className="stage-rec-actions">
     <button type="button" className="button button-outline" disabled={disabled||!item||!!ext&&(!title.trim()||!url.trim())} onClick={()=>{if(item){const ok=catalog.onAdd(item.versionId,ext?{title,url,sourceNote:note}:undefined);if(ok)clear();else setFailed(true)}}}>{copy.addSource}</button>
    </div>
   </>}
   <div className="stage-rec-actions" role="group" aria-label={copy.page}>
    <button type="button" className="button button-outline" disabled={disabled||catalog.page<=1} onClick={()=>{clear();catalog.onPageChange(catalog.page-1)}}>{copy.previous}</button><span>{copy.page} {catalog.page} / {Math.max(catalog.page,pages)}</span><button type="button" className="button button-outline" disabled={disabled||catalog.page>=pages} onClick={()=>{clear();catalog.onPageChange(catalog.page+1)}}>{copy.next}</button>
   </div>
  </>}
 </section>
}
