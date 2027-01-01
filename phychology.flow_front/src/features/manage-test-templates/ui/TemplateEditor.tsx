import { useId,useLayoutEffect,useRef,useState,type FormEvent } from 'react'
import { canSaveDraft,publishable,type DraftContent,type DraftTemplate,type TemplateQuestion } from '@/entities/test-template'
import type { TemplateCopy } from '../model/templateCopy'
import { TemplatePreview } from './TemplatePreview'
import {ScoringEditor} from './ScoringEditor'
import {ScoringPreview} from './ScoringPreview'
import type {PreviewRequest} from '../model/useScoringPreview'
import {invalidateQuestion} from '../model/scoringEditor'

import { errorCopy, type ActionFailure, type ActionResult } from '../model/actions'
const fields=(draft:DraftTemplate):DraftContent=>({title:draft.title,author:draft.author,instructions:draft.instructions,questions:structuredClone(draft.questions),...('scoringPlan' in draft?{scoringPlan:structuredClone(draft.scoringPlan)}:{})})
const nextQuestion=():TemplateQuestion=>({id:crypto.randomUUID(),type:'TEXT',prompt:'',required:false})
function changeType(q:TemplateQuestion,type:TemplateQuestion['type']):TemplateQuestion{
 const base={id:q.id,prompt:q.prompt,required:q.required}
 return type==='TEXT'?{...base,type}:type==='NUMBER'?{...base,type,min:null,max:null}:{...base,type,options:['','']}
}
export function TemplateEditor({initial,copy,busy,ready,save,publish,reload,close,runPreview,privateChanged}:{
 initial:DraftTemplate;copy:TemplateCopy;busy:boolean;ready:boolean;
 save:(revision:number,baseVersionId:string|null,content:DraftContent)=>Promise<ActionResult<DraftTemplate>>;
 publish:(revision:number,baseVersionId:string|null,confirmScoringCopyAllowed?:true)=>Promise<ActionResult<unknown>>;
 reload:()=>Promise<ActionResult<DraftTemplate>>;close:()=>void;runPreview:PreviewRequest;privateChanged:(value:boolean)=>void
}){
 const baseId=useId()
 const [ack,setAck]=useState(initial)
 const [draft,setDraft]=useState(()=>fields(initial))
 useLayoutEffect(()=>{privateChanged(!!draft.scoringPlan||!!ack.scoringPlan)},[draft.scoringPlan,ack.scoringPlan,privateChanged])
 const [preview,setPreview]=useState(false)
 const [problem,setProblem]=useState<ActionFailure|null>(null)
 const [latest,setLatest]=useState<DraftTemplate|null>(null)
 const [notice,setNotice]=useState('')
 const [confirm,setConfirm]=useState(false),[copyConsent,setCopyConsent]=useState(false)
 const [closeRequested,setCloseRequested]=useState(false)
 const safeClose=useRef<HTMLButtonElement>(null),closeButton=useRef<HTMLButtonElement>(null)
 const lock=useRef(false)
 const focus=useRef<string|null>(null)
 const addQuestionButton=useRef<HTMLButtonElement>(null)
 const confirmButton=useRef<HTMLButtonElement>(null)
 const optionFocus=useRef<string|null>(null)
 const optionInputs=useRef(new Map<string,HTMLInputElement>())
 useLayoutEffect(()=>{if(confirm)confirmButton.current?.focus()},[confirm])
 useLayoutEffect(()=>{if(closeRequested)safeClose.current?.focus()},[closeRequested])
 const questionInputs=useRef(new Map<string,HTMLTextAreaElement>())
 useLayoutEffect(()=>{
  if(optionFocus.current){const k=optionFocus.current;optionFocus.current=null;optionInputs.current.get(k)?.focus();return}
  if(focus.current){const k=focus.current;focus.current=null;if(k==='add')addQuestionButton.current?.focus();else questionInputs.current.get(k)?.focus()}
 },[draft.questions])
 const dirty=JSON.stringify(draft)!==JSON.stringify(fields(ack))
 const blocked=problem==='conflict'||problem==='uncertain'||problem==='unavailable'
 const valid=canSaveDraft(ack.revision,ack.baseVersionId,draft)
 const canPublish=!dirty&&publishable(draft)
 const needsConsent=ack.scope==='GLOBAL'&&ack.copyAllowed&&!!ack.scoringPlan
 function requestClose(){if(busy||lock.current)return;if(dirty||problem==='uncertain'||problem==='conflict'){setCloseRequested(true);setConfirm(false)}else close()}
 function cancelClose(){setCloseRequested(false);requestAnimationFrame(()=>closeButton.current?.focus())}
 function changeField(key:'title'|'author'|'instructions',value:string){setDraft(d=>({...d,[key]:value}));setNotice('');setConfirm(false)}
 function changeQuestion(id:string,change:(q:TemplateQuestion)=>TemplateQuestion){
  setDraft(d=>{const before=d.questions.find(q=>q.id===id);if(!before)return d;const after=change(before);return {...d,questions:d.questions.map(q=>q.id===id?after:q),...('scoringPlan' in d?{scoringPlan:invalidateQuestion(d.scoringPlan,before,after)}:{})}});setNotice('');setConfirm(false)
 }
 function move(i:number,offset:number){
  const to=i+offset
  if(busy||lock.current||to<0||to>=draft.questions.length)return
  focus.current=draft.questions[i].id
  setDraft(d=>{const questions=[...d.questions];const item=questions[i];questions[i]=questions[to];questions[to]=item;return {...d,questions}})
  setNotice(copy.moved);setConfirm(false)
 }
 function remove(i:number){
  if(busy||lock.current)return
  focus.current=(draft.questions[i+1]??draft.questions[i-1])?.id??'add'
  const id=draft.questions[i].id
  setDraft(d=>({...d,questions:d.questions.filter(q=>q.id!==id)}));setNotice('');setConfirm(false)
 }
 async function saveLocal(event:FormEvent){
  event.preventDefault()
  if(!ready||busy||lock.current||blocked||!dirty)return
  if(!valid){setProblem('invalid');return}
  lock.current=true;setProblem(null);setLatest(null);setNotice('')
  try{
   const result=await save(ack.revision,ack.baseVersionId,draft)
   if(result.ok){setAck(result.value);setDraft(fields(result.value));setNotice(copy.saved)}
   else setProblem(result.reason)
  }finally{lock.current=false}
 }
 async function publishLocal(){
  if(!ready||busy||lock.current||blocked||!canPublish||!confirm||needsConsent&&!copyConsent)return
  lock.current=true;setConfirm(false);setProblem(null);setNotice('')
  try{const result=await publish(ack.revision,ack.baseVersionId,needsConsent&&copyConsent?true:undefined);if(!result.ok)setProblem(result.reason)}finally{lock.current=false}
 }
 async function checkCurrent(){
  if(busy||lock.current)return
  lock.current=true;setLatest(null)
  try{
   const result=await reload()
   if(result.ok){setLatest(result.value)}
   else setProblem(result.reason==='sessionChanged'?result.reason:'unavailable')
  }finally{lock.current=false}
 }
 return <section className="test-templates-panel test-templates-editor" aria-labelledby={baseId+'-heading'}>
  <div className="test-templates-card-heading"><h2 id={baseId+'-heading'}>{copy.drafts}: {ack.title||copy.untitled}</h2><button ref={closeButton} type="button" className="button button-outline" disabled={busy||closeRequested} onClick={requestClose}>{copy.close}</button></div>
  {closeRequested?<section className="test-templates-panel" aria-labelledby={baseId+'-close'} onKeyDown={event=>{if(event.key==='Escape'){event.preventDefault();cancelClose()}}}>
   <h3 id={baseId+'-close'}>{copy.closeDirty}</h3>
   {dirty&&<p>{copy.closeDirtyNote}</p>}
   {(problem==='uncertain'||problem==='conflict')&&<p role="alert" className="test-templates-error">{copy.closeUnknownNote}</p>}
   <div className="test-templates-actions"><button ref={safeClose} type="button" className="button button-outline" onClick={cancelClose}>{copy.continueEditing}</button><button type="button" className="button button-outline" disabled={busy} onClick={close}>{copy.discardClose}</button></div>
  </section>:<>
  <p className="test-templates-meta">{copy.revision} {ack.revision} · {draft.scoringPlan?copy.scored:copy.unscored}</p><p className="test-templates-muted">{copy.emptyDraft}</p>
  <form className="test-templates-form" noValidate onSubmit={e=>void saveLocal(e)} aria-busy={busy}>
   <label className="test-templates-field">{copy.name}<input autoFocus value={draft.title} maxLength={200} disabled={busy} onChange={e=>changeField('title',e.currentTarget.value)}/></label>
   <label className="test-templates-field">{copy.author}<input value={draft.author} maxLength={200} disabled={busy} onChange={e=>changeField('author',e.currentTarget.value)}/></label>
   <label className="test-templates-field">{copy.instructions}<textarea value={draft.instructions} maxLength={2000} disabled={busy} rows={3} onChange={e=>changeField('instructions',e.currentTarget.value)}/></label>
   <h3>{copy.count}: {draft.questions.length}/60</h3>
   <ol className="test-templates-question-list">
    {draft.questions.map((q,i)=><li className="test-templates-question" key={q.id}>
     <div className="test-templates-question-heading">
      <h3>{copy.question} {i+1}</h3>
      <div className="test-templates-question-actions">
       <button type="button" disabled={busy||i===0} aria-label={`${copy.up}: ${copy.question} ${i+1}`} onClick={()=>move(i,-1)}>↑</button>
       <button type="button" disabled={busy||i===draft.questions.length-1} aria-label={`${copy.down}: ${copy.question} ${i+1}`} onClick={()=>move(i,1)}>↓</button>
       <button type="button" disabled={busy} aria-label={`${copy.removeQuestion}: ${i+1}`} onClick={()=>remove(i)}>{copy.removeQuestion}</button>
      </div>
     </div>
     <label className="test-templates-field">{copy.prompt} {i+1}<textarea ref={el=>{if(el)questionInputs.current.set(q.id,el);else questionInputs.current.delete(q.id)}} value={q.prompt} maxLength={500} disabled={busy} rows={2} onChange={e=>{const value=e.currentTarget.value;changeQuestion(q.id,old=>({...old,prompt:value}))}}/></label>
     <label className="test-templates-field">{copy.kind} {i+1}<select value={q.type} disabled={busy} onChange={e=>{const value=e.currentTarget.value;if(value==='TEXT'||value==='SINGLE_CHOICE'||value==='NUMBER')changeQuestion(q.id,old=>changeType(old,value))}}>
      <option value="TEXT">{copy.text}</option><option value="SINGLE_CHOICE">{copy.choice}</option><option value="NUMBER">{copy.number}</option>
     </select></label>
     <label className="test-templates-check"><input type="checkbox" checked={q.required} disabled={busy} onChange={e=>{const value=e.currentTarget.checked;changeQuestion(q.id,old=>({...old,required:value}))}}/>{copy.required}</label>
     {q.type==='SINGLE_CHOICE'&&<>
      <ul className="test-templates-options">{q.options.map((option,j)=><li className="test-templates-option" key={j}>
       <label className="test-templates-field">{copy.option} {j+1}<input ref={node=>{const key=q.id+':'+j;if(node)optionInputs.current.set(key,node);else optionInputs.current.delete(key)}} value={option} maxLength={200} disabled={busy} onChange={e=>{const value=e.currentTarget.value;changeQuestion(q.id,old=>old.type==='SINGLE_CHOICE'?{...old,options:old.options.map((item,k)=>k===j?value:item)}:old)}}/></label>
       <button type="button" disabled={busy} aria-label={`${copy.removeOption}: ${j+1}`} onClick={()=>{focus.current=q.id;changeQuestion(q.id,old=>old.type==='SINGLE_CHOICE'?{...old,options:old.options.filter((_,k)=>k!==j)}:old)}}>{copy.removeOption}</button>
      </li>)}</ul><button type="button" className="button button-outline" disabled={busy||q.options.length>=20} onClick={()=>{optionFocus.current=q.id+':'+q.options.length;changeQuestion(q.id,old=>old.type==='SINGLE_CHOICE'?{...old,options:[...old.options,'']}:old)}}>{copy.addOption}</button>
     </>}
     {q.type==='NUMBER'&&<div className="test-templates-number-range">
      {(['min','max'] as const).map(key=><label className="test-templates-field" key={key}>{copy[key]}<input type="number" step={1} min={-1000000} max={1000000} value={q[key]??''} disabled={busy} onChange={e=>{const value=e.currentTarget.value===''?null:Number(e.currentTarget.value);changeQuestion(q.id,old=>old.type==='NUMBER'?{...old,[key]:value}:old)}}/></label>)}
     </div>}
    </li>)}
   </ol>
   <button ref={addQuestionButton} type="button" className="button button-outline" disabled={busy||draft.questions.length>=60} onClick={()=>{const next=nextQuestion();focus.current=next.id;setDraft(d=>({...d,questions:[...d.questions,next]}));setNotice('');setConfirm(false)}}>{copy.addQuestion}</button>
   {'scoringPlan' in initial&&<ScoringEditor plan={draft.scoringPlan??null} questions={draft.questions} copy={copy} busy={busy} change={scoringPlan=>{setDraft(d=>({...d,scoringPlan}));setConfirm(false);setNotice('')}}/>}
   {draft.scoringPlan&&!valid&&<p role="alert" className="test-templates-error">{copy.invalidScoring}</p>}
   {notice&&<p role="status" className="test-templates-status">{notice}</p>}
   {problem&&<p role="alert" className="test-templates-error">{errorCopy(copy,problem)}</p>}
   {blocked&&<button type="button" className="button button-outline" disabled={busy} onClick={()=>void checkCurrent()}>{copy.conflictRefresh}</button>}
   {latest&&<div className="test-templates-preview">
    <h3>{copy.current}: {copy.revision} {latest.revision}</h3>{latest.baseVersionId!==ack.baseVersionId&&<p role="alert">{copy.baseChanged}</p>}<TemplatePreview content={fields(latest)} copy={copy}/>
    <button type="button" className="button button-outline" disabled={busy} onClick={()=>{setAck(latest);setLatest(null);setProblem(null);setConfirm(false)}}>{copy.rebase}</button>
   </div>}
   <p className="test-templates-muted">{dirty?copy.saveBefore:copy.unchanged}</p>
   {!publishable(draft)&&<p className="test-templates-muted">{copy.invalidPublish}</p>}
   <div className="test-templates-actions">
    <button type="submit" className="button button-gold" disabled={busy||!ready||blocked||!dirty||!valid}>{busy?copy.working:copy.save}</button>
    <button type="button" className="button button-outline" disabled={busy} aria-expanded={preview} onClick={()=>setPreview(!preview)}>{preview?copy.hidePreview:copy.preview}</button>
    <button type="button" className="button button-gold" disabled={busy||!ready||blocked||!canPublish} onClick={()=>{setCopyConsent(false);setConfirm(true)}}>{copy.publish}</button>
   </div>
   {confirm&&<div className="test-templates-actions"><p>{copy.confirmPublish}</p>{needsConsent&&<label className="test-templates-check"><input type="checkbox" checked={copyConsent} onChange={e=>setCopyConsent(e.currentTarget.checked)}/>{copy.scoringCopyConsent}</label>}<button ref={confirmButton} type="button" className="button button-gold" disabled={busy||!ready||!canPublish||blocked||needsConsent&&!copyConsent} onClick={()=>void publishLocal()}>{copy.confirmPublication}</button><button type="button" className="button button-outline" onClick={()=>setConfirm(false)}>{copy.close}</button></div>}
  </form>
  {preview&&<TemplatePreview content={draft} copy={copy}/> }
  {ack.scoringPlan&&!dirty&&ready&&!busy&&!blocked&&<ScoringPreview key={ack.templateId+':'+ack.baseVersionId+':'+ack.revision} draft={ack} copy={copy} ready={ready} run={runPreview}/>}
  </>}
 </section>
}
