import {useState} from 'react'
import type {DraftTemplate,TemplateActor} from '@/entities/test-template'
import type {Language} from '@/shared/i18n'
import {blankQuestion,reviewedDraftContent,type ProposedQuestion} from '../model/pdfDraftParser'
import {pdfCopy,warningCopy} from '../model/copy'
import {usePdfImport} from '../model/usePdfImport'
import './pdfImport.css'

export function PdfImportWorkspace({actor,language,verified,close,onCreated,accessBoundary}:{actor:TemplateActor;language:Language;verified:boolean;close:()=>void;onCreated:(draft:DraftTemplate)=>void;accessBoundary:()=>void}){
 const c=pdfCopy[language],m=usePdfImport(actor,verified,onCreated,accessBoundary),[closing,setClosing]=useState(false)
 const p=m.proposal,busy=['inspecting','extracting','committing'].includes(m.state)
 const reviewed=p&&reviewedDraftContent(p),valid=!!reviewed?.ok
 const btn='button button-outline',primary='button button-gold'
 function question(id:string,patch:Partial<ProposedQuestion>){if(p)m.update({...p,questions:p.questions.map(q=>q.id===id?{...q,...patch}:q)})}
 const closeRequest=()=>{if(p||m.state==='uncertain')setClosing(true);else close()}
 const rangeOk=/^\d+$/.test(m.start)&&/^\d+$/.test(m.end)&&Number(m.start)>=1&&Number(m.end)>=Number(m.start)&&Number(m.end)<=m.count&&Number(m.end)-Number(m.start)<20

 return <>{!verified&&<p role="status">{c.busy}</p>}<section className="pdf-import" hidden={!verified} inert={!verified} aria-busy={busy}>
  <div className="pdf-import-heading"><h2>{c.title}</h2><button type="button" className={btn} disabled={m.state==='committing'} onClick={closeRequest}>{c.close}</button></div>
  <p className="pdf-import-note">{c.notice}</p>
  {closing&&<div className="pdf-import-panel" role="alert"><p>{c.closeWarning}</p><div className="pdf-import-actions"><button type="button" className={btn} onClick={()=>setClosing(false)}>{c.back}</button><button type="button" className={btn} onClick={close}>{c.close}</button></div></div>}
  {!closing&&<>
  {m.state==='idle'&&<label className="pdf-import-field">{c.choose}<input type="file" accept=".pdf,application/pdf" onClick={m.markPicker} ref={node=>{if(node)node.oncancel=m.cancelPicker}} onChange={e=>{const selected=e.currentTarget.files?.[0];e.currentTarget.value='';if(selected)void m.selectFile(selected)}}/></label>}
  {m.state==='range'&&<div className="pdf-import-panel"><h3>{c.range}</h3><p>{c.pages}: {m.count}</p><div className="pdf-import-actions"><label className="pdf-import-field">{c.start}<input inputMode="numeric" value={m.start} onChange={e=>m.setStart(e.currentTarget.value)}/></label><label className="pdf-import-field">{c.end}<input inputMode="numeric" value={m.end} onChange={e=>m.setEnd(e.currentTarget.value)}/></label></div><button type="button" className={primary} disabled={!rangeOk} onClick={()=>void m.extract()}>{c.extract}</button></div>}
  {busy&&<p role="status">{m.state==='committing'?c.pending:c.busy}{m.state==='extracting'?' '+m.progress+'%':''}</p>}
  {m.state==='scan'&&<p role="alert">{c.scan}</p>}
  {m.state==='error'&&<p role="alert">{c.error}</p>}
  {m.state==='retired'&&<p role="status">{c.stale}</p>}
  {m.state==='rejected'&&<p role="alert">{c.rejected}</p>}
  {m.state==='done'&&<p role="status">{c.done}</p>}
  {m.state==='uncertain'&&<div className="pdf-import-panel"><p role="alert">{c.unknownWrite}</p><div className="pdf-import-actions"><button type="button" className={btn} onClick={()=>void m.check()}>{c.check}</button><button type="button" className={primary} disabled={!m.checked} onClick={()=>void m.commit(true)}>{c.retry}</button></div></div>}
  {p&&(m.state==='editing'||m.state==='review')&&<div className="pdf-import-grid">
   <section className="pdf-import-panel"><h3>{c.source}</h3><p>{c.layout}</p>{p.warnings.length>0&&<ul>{p.warnings.map((w,i)=><li key={i}>{w.page!==undefined?c.page+" "+w.page+": ":""}{warningCopy[language][w.code]}</li>)}</ul>}{m.pages.map(page=><details key={page.page} open><summary>{c.page} {page.page}</summary><pre>{page.text}</pre></details>)}
   {p.fragments.length>0&&<details><summary>{c.fragments} ({p.fragments.length})</summary>{p.fragments.map((f,i)=><p key={i}>{c.page} {f.page}: {f.text}</p>)}</details>}</section>
   <section className="pdf-import-panel"><h3>{c.proposal}</h3>
    <fieldset disabled={m.state==='review'} className="pdf-import-fields">
     <label className="pdf-import-field">{c.name}<input value={p.title} onChange={e=>m.update({...p,title:e.currentTarget.value})}/></label>
     <label className="pdf-import-field">{c.author}<input value={p.author} onChange={e=>m.update({...p,author:e.currentTarget.value})}/></label>
     <label className="pdf-import-field">{c.instructions}<textarea rows={3} value={p.instructions} onChange={e=>m.update({...p,instructions:e.currentTarget.value})}/></label>
     {p.questions.map((q,i)=><fieldset key={q.id} className="pdf-import-question"><legend>{c.question} {i+1} {q.sourcePages.length>0&&'· '+c.page+' '+q.sourcePages.join(', ')}</legend>
      <label className="pdf-import-field">{c.question}<textarea rows={2} value={q.prompt} onChange={e=>question(q.id,{prompt:e.currentTarget.value})}/></label>
      <label className="pdf-import-field">{c.type}<select value={q.type} onChange={e=>question(q.id,{type:e.currentTarget.value as ProposedQuestion['type']})}><option value="UNKNOWN">{c.unknown}</option><option value="TEXT">{c.text}</option><option value="SINGLE_CHOICE">{c.choice}</option><option value="NUMBER">{c.number}</option></select></label>
      <label className="pdf-import-field">{c.required}<select value={q.required===null?'':String(q.required)} onChange={e=>question(q.id,{required:e.currentTarget.value===''?null:e.currentTarget.value==='true'})}><option value="">{c.unknown}</option><option value="true">{c.yes}</option><option value="false">{c.no}</option></select></label>
      {q.options.map((value,j)=><div className="pdf-import-actions" key={j}><label className="pdf-import-field">{c.option} {j+1}<input value={value} onChange={e=>question(q.id,{options:q.options.map((o,k)=>k===j?e.currentTarget.value:o)})}/></label><button type="button" className={btn} aria-label={c.remove+' '+c.option+' '+(j+1)} onClick={()=>question(q.id,{options:q.options.filter((_,k)=>j!==k)})}>{c.remove}</button></div>)}
      {q.type==='SINGLE_CHOICE'&&<button type="button" className={btn} disabled={q.options.length>=20} onClick={()=>question(q.id,{options:[...q.options,'']})}>{c.addOption}</button>}
      {q.type==='NUMBER'&&<div className="pdf-import-actions"><label className="pdf-import-field">{c.min}<input inputMode="numeric" value={q.min} onChange={e=>question(q.id,{min:e.currentTarget.value})}/></label><label className="pdf-import-field">{c.max}<input inputMode="numeric" value={q.max} onChange={e=>question(q.id,{max:e.currentTarget.value})}/></label></div>}
      <button type="button" className={btn} onClick={()=>m.update({...p,questions:p.questions.filter(item=>item.id!==q.id)})}>{c.remove} {c.question} {i+1}</button>
     </fieldset>)}
     <button type="button" className={btn} disabled={p.questions.length>=60} onClick={()=>m.update({...p,questions:[...p.questions,blankQuestion()]})}>{c.add}</button>
    </fieldset>
    {m.state==='editing'&&<>{!valid&&<p role="status">{c.invalid}</p>}<button type="button" className={primary} disabled={!valid} onClick={m.review}>{c.review}</button></>}
    {m.state==='review'&&<><p>{c.reviewNote}</p><label className="pdf-import-check"><input type="checkbox" checked={m.ack} onChange={e=>m.setAck(e.currentTarget.checked)}/>{c.ack}</label><div className="pdf-import-actions"><button type="button" className={btn} onClick={m.back}>{c.back}</button><button type="button" className={primary} disabled={!m.ack||!valid} onClick={()=>void m.commit()}>{c.confirm}</button></div></>}
   </section>
  </div>}
  </>}
 </section></>
}
