import {useEffect,useLayoutEffect,useRef,useState,type FormEvent} from 'react'
import {useQuery,useQueryClient} from '@tanstack/react-query'
import {ApiError} from '@/shared/api/http'
import {SESSION_KEY,PSYCHOLOGIST_LOGOUT_KEY,type SessionUser} from '@/entities/session'
import {assignmentInputSchema,assignmentsKey,assignmentsOptions,ASSIGNMENT_LIMIT,createAssignment,type AssignmentInput} from '@/entities/assignment'
import {getPublishedTemplates,getExternalLinks,TEMPLATE_LIMIT} from '@/entities/test-template'
import type {Language} from '@/shared/i18n'
import {assignmentsCopy,type AssignmentsCopy} from './copy'
import {Availability,Pagination,ScheduleMeta} from './components'
import './assignments.css'

const isBoundary=(e:unknown)=>e instanceof ApiError&&(e.status===401||e.status===403||e.code==='SESSION_CHANGED')
type Outcome='uncertain'|'invalid'|'missing'|'conflict'|'failed'
function issue(error:unknown):Outcome{
 if(!(error instanceof ApiError)||error.status>=500)return 'uncertain'
 if(error.code==='ASSIGNMENT_CONFLICT')return 'conflict'
 if(error.status===404)return 'missing'
 if(error.status===422||error.status===400)return 'invalid'
 return 'failed'
}
function message(copy:AssignmentsCopy,outcome:Outcome){return outcome==='uncertain'?copy.uncertain:outcome==='invalid'?copy.invalid:outcome==='missing'?copy.missing:outcome==='conflict'?copy.conflict:copy.error}

export function PsychAssignments({actorId,cardId,cardNumber,language,verified,close,accessBoundary}:{actorId:string;cardId:string;cardNumber:number;language:Language;verified:boolean;close:()=>void;accessBoundary:()=>void}){
 const copy=assignmentsCopy[language],client=useQueryClient(),heading=useRef<HTMLHeadingElement>(null)
 const [page,setPage]=useState(1),[editor,setEditor]=useState(false),[busy,setBusy]=useState(false)
 const [documentReady,setDocumentReady]=useState(true)
 const [previousVerified,setPreviousVerified]=useState(verified)
 const [notice,setNotice]=useState(''),[outcome,setOutcome]=useState<Outcome|null>(null),[attempt,setAttempt]=useState<AssignmentInput|null>(null),[checked,setChecked]=useState(false)
 const [kind,setKind]=useState<''|'BUILT_IN'|'EXTERNAL'>(''),[sourcePage,setSourcePage]=useState(1),[versionId,setVersionId]=useState(''),[visibility,setVisibility]=useState<''|'FULL'|'AFTER_REVIEW'>('')
 const [title,setTitle]=useState(''),[url,setUrl]=useState(''),[sourceNote,setSourceNote]=useState('')
 const [firstDate,setFirstDate]=useState(''),[zone,setZone]=useState(''),[early,setEarly]=useState('0')
 const [requestId,setRequestId]=useState(()=>crypto.randomUUID())
 const mounted=useRef(false),live=useRef(false),lock=useRef(false),handled=useRef(false),generation=useRef(0),write=useRef<AbortController|null>(null),documentEpoch=useRef(0)
 const query=useQuery({...assignmentsOptions(actorId,cardId,page),enabled:verified&&documentReady})
 const sources=useQuery({
  queryKey:[...assignmentsKey(actorId,cardId),'source',kind,sourcePage],
  queryFn:async({signal})=>kind==='BUILT_IN'?{kind:'BUILT_IN' as const,...await getPublishedTemplates({role:'PSYCHOLOGIST',id:actorId},sourcePage,signal)}:{kind:'EXTERNAL' as const,...await getExternalLinks({role:'PSYCHOLOGIST',id:actorId},sourcePage,signal)},
  enabled:verified&&documentReady&&editor&&!!kind,gcTime:0,staleTime:0,retry:false,refetchOnWindowFocus:false,networkMode:'always',
 })
 if(previousVerified!==verified){setPreviousVerified(verified);if(!verified){setChecked(false);if(busy){setBusy(false);setOutcome('uncertain')}}}
 const boundary=isBoundary(query.error)||isBoundary(sources.error)
 const ready=verified&&documentReady&&!boundary&&query.isSuccess&&!query.isFetching
 const catalog=verified&&documentReady&&!boundary&&sources.isSuccess&&!sources.isFetching?sources.data:undefined
 const data=ready?query.data:undefined
 useLayoutEffect(()=>{live.current=ready;return()=>{live.current=false}},[ready])
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;write.current?.abort();write.current=null}},[])
 // A departing/hidden document or session verification retires in-flight callbacks.
 // Keep an ambiguous immutable payload only in this same actor/card component.
 useLayoutEffect(()=>{
  if(verified&&documentReady)return
  live.current=false;generation.current++
  if(write.current){write.current.abort();write.current=null;lock.current=false}
 },[verified,documentReady])
 useEffect(()=>{
  function hide(){
   documentEpoch.current++;live.current=false;setDocumentReady(false);generation.current++;setChecked(false)
   if(write.current){write.current.abort();write.current=null;lock.current=false;setBusy(false);setOutcome('uncertain');setChecked(false)}
  }
  async function verify(){
   hide()
   const epoch=documentEpoch.current
   await client.invalidateQueries({queryKey:SESSION_KEY}).catch(()=>{})
   if(mounted.current&&documentEpoch.current===epoch&&client.getQueryState(SESSION_KEY)?.status==='success'&&client.getQueryState(SESSION_KEY)?.fetchStatus==='idle'&&client.getQueryData<SessionUser|null>(SESSION_KEY)?.id===actorId)setDocumentReady(true)
  }
  const visibility=()=>{if(document.visibilityState==='hidden')hide();else void verify()}
  const focus=()=>void verify()
  const show=(event:PageTransitionEvent)=>{if(event.persisted)void verify()}
  window.addEventListener('focus',focus);document.addEventListener('visibilitychange',visibility);window.addEventListener('pagehide',hide);window.addEventListener('pageshow',show)
  return()=>{window.removeEventListener('focus',focus);document.removeEventListener('visibilitychange',visibility);window.removeEventListener('pagehide',hide);window.removeEventListener('pageshow',show)}
 },[actorId,client])
 useLayoutEffect(()=>{heading.current?.focus()},[])
 useEffect(()=>{
  if(boundary&&!handled.current){handled.current=true;accessBoundary()}
  if(!boundary)handled.current=false
 },[boundary,accessBoundary])
 function canAct(){return mounted.current&&live.current&&client.getQueryState(SESSION_KEY)?.fetchStatus==='idle'&&client.getQueryData<SessionUser|null>(SESSION_KEY)?.id===actorId&&client.isMutating({mutationKey:PSYCHOLOGIST_LOGOUT_KEY,exact:true})===0}
 function reset(){
  setKind('');setSourcePage(1);setVersionId('');setVisibility('');setTitle('');setUrl('');setSourceNote('');setFirstDate('');setZone('');setEarly('0');setRequestId(crypto.randomUUID());setAttempt(null);setOutcome(null);setChecked(false)
 }
 function openEditor(){reset();setNotice('');setEditor(true)}
 function cancelEditor(){reset();setEditor(false);heading.current?.focus()}
 const uncertain=outcome==='uncertain'
 const fieldsDisabled=busy||uncertain||!ready
 async function submit(e:FormEvent){
  e.preventDefault()
  if(lock.current||!canAct()||uncertain&&(!checked||!attempt))return
  if(!uncertain&&kind==='BUILT_IN'&&(!catalog||catalog.kind!=='BUILT_IN'||!catalog.items.some(x=>x.versionId===versionId))){setOutcome('invalid');return}
  const candidate=uncertain&&attempt?attempt:{clientRequestId:requestId,schedule:{mode:'single',firstDate,timeZone:zone,earlyOpeningDays:early===''?-1:Number(early),total:1},source:kind==='BUILT_IN'?{kind,versionId,resultVisibility:visibility}:kind==='EXTERNAL'?{kind,title,url,sourceNote}:null}
  const parsed=assignmentInputSchema.safeParse(candidate)
  if(!parsed.success){setOutcome('invalid');return}
  const input=parsed.data
  setAttempt(input);lock.current=true;setBusy(true);setChecked(false);setNotice('');setOutcome(null)
  const controller=new AbortController(),token=++generation.current;write.current=controller
  const current=()=>mounted.current&&!controller.signal.aborted&&generation.current===token
  try{
   await createAssignment(actorId,cardId,input,controller.signal)
   if(!current())return
   if(!canAct()){setOutcome('uncertain');return}
   reset();setEditor(false);setNotice(copy.created);setPage(1);void client.invalidateQueries({queryKey:assignmentsKey(actorId,cardId)});heading.current?.focus()
  }catch(error){
   if(!current())return
   if(isBoundary(error)){accessBoundary();return}
   const result=issue(error)
   if(uncertain&&attempt){setOutcome('uncertain');setNotice('');setChecked(false);return}
   setOutcome(result)
   // Reuse the key exclusively for ambiguous same-payload replay. Known validation/missing/conflict allow a new deliberate request.
   if(result!=='uncertain'){setAttempt(null);setRequestId(crypto.randomUUID())}
   if(result==='conflict'||result==='missing')void client.invalidateQueries({queryKey:assignmentsKey(actorId,cardId)})
  }finally{if(write.current===controller){write.current=null;lock.current=false;if(current())setBusy(false)}}
 }
 async function check(){
  if(lock.current||busy||!verified)return
  lock.current=true;setChecked(false)
  const token=generation.current,documentToken=documentEpoch.current
  try{const result=await query.refetch();if(mounted.current&&generation.current===token&&documentEpoch.current===documentToken&&document.visibilityState==="visible"&&result.isSuccess&&!isBoundary(result.error)&&client.getQueryState(SESSION_KEY)?.fetchStatus==="idle"&&client.getQueryData<SessionUser|null>(SESSION_KEY)?.id===actorId&&client.isMutating({mutationKey:PSYCHOLOGIST_LOGOUT_KEY,exact:true})===0)setChecked(true)}finally{lock.current=false}
 }
 const detected=(()=>{try{return Intl.DateTimeFormat().resolvedOptions().timeZone}catch{return 'UTC'}})()
 const availableZones=[...new Set(['UTC',detected,'Europe/Chisinau','Europe/Bucharest','Europe/Warsaw','Europe/Berlin','Europe/London','America/New_York','Asia/Almaty'])]
 return <section className="assignments-workspace">
  <div className="assignments-heading"><h2 ref={heading} tabIndex={-1}>{verified&&documentReady&&!boundary?copy.assignmentFor+' №'+cardNumber:copy.title}</h2><div className="assignments-actions"><button className="button button-outline" type="button" disabled={busy||uncertain} onClick={close}>{copy.close}</button>{data&&<button className="button button-gold" type="button" disabled={busy||editor} onClick={openEditor}>{copy.newAssignment}</button>}</div></div>
  <p className="assignments-muted">{copy.intro}</p>
  {!verified||!documentReady||boundary?<p role="status" className="assignments-status">{copy.loading}</p>:<>
   {notice&&data&&<p role="status" className="assignments-status">{notice}</p>}
   {query.isFetching&&<p role="status" className="assignments-status">{copy.loading}</p>}
   {query.isError&&!query.isFetching&&<p role="alert" className="assignments-error">{copy.error} <button type="button" className="button button-outline" onClick={()=>void query.refetch()}>{copy.retry}</button></p>}
   {data&&<>
    {editor&&<div className="assignments-panel"><form className="assignments-form" onSubmit={e=>void submit(e)} noValidate aria-busy={busy}>
     <label className="assignments-field">{copy.source}<select autoFocus required value={kind} disabled={fieldsDisabled} onChange={e=>{const value=e.target.value;setKind(value==='BUILT_IN'||value==='EXTERNAL'?value:'');setVersionId('');setVisibility('');setSourcePage(1)}}><option value="">{copy.chooseSource}</option><option value="BUILT_IN">{copy.builtIn}</option><option value="EXTERNAL">{copy.external}</option></select></label>
     {kind==='BUILT_IN'&&<>
      <label className="assignments-field">{copy.chooseVersion}<select value={catalog?.kind==='BUILT_IN'&&catalog.items.some(x=>x.versionId===versionId)?versionId:''} required disabled={fieldsDisabled||catalog?.kind!=='BUILT_IN'} onChange={e=>setVersionId(e.target.value)}><option value="">{copy.chooseVersion}</option>{catalog?.kind==='BUILT_IN'&&catalog.items.map(x=><option key={x.versionId} value={x.versionId}>{x.title} · {copy.version} {x.versionNumber}</option>)}</select></label>
      <label className="assignments-field">{copy.visibility}<select value={visibility} required disabled={fieldsDisabled} onChange={e=>setVisibility(e.target.value==='FULL'?'FULL':e.target.value==='AFTER_REVIEW'?'AFTER_REVIEW':'')}><option value="">{copy.chooseSource}</option><option value="FULL">{copy.full}</option><option value="AFTER_REVIEW">{copy.afterReview}</option></select><span className="assignments-muted">{copy.visibilityHint}</span></label>
     </>}
     {kind==='EXTERNAL'&&<>
      <label className="assignments-field">{copy.savedLinks}<select value="" disabled={fieldsDisabled||catalog?.kind!=='EXTERNAL'} onChange={e=>{if(catalog?.kind==='EXTERNAL'){const item=catalog.items.find(x=>x.id===e.target.value);if(item){setTitle(item.title);setUrl(item.url);setSourceNote(item.sourceNote)}}}}><option value="">{copy.chooseLink}</option>{catalog?.kind==='EXTERNAL'&&catalog.items.map(x=><option key={x.id} value={x.id}>{x.title}</option>)}</select></label>
      <label className="assignments-field">{copy.titleField}<input required maxLength={200} value={title} disabled={fieldsDisabled} onChange={e=>setTitle(e.target.value)}/></label>
      <label className="assignments-field">{copy.url}<input required type="url" maxLength={2048} value={url} disabled={fieldsDisabled} onChange={e=>setUrl(e.target.value)}/><span className="assignments-muted">{copy.sourceHint}</span></label>
      <label className="assignments-field">{copy.sourceNote}<input maxLength={500} value={sourceNote} disabled={fieldsDisabled} onChange={e=>setSourceNote(e.target.value)}/></label>
     </>}
     {kind&&sources.isFetching&&<p role="status">{copy.loading}</p>}
     {kind&&sources.isError&&<p role="alert" className="assignments-error">{copy.sourceError} <button className="button button-outline" type="button" disabled={fieldsDisabled} onClick={()=>void sources.refetch()}>{copy.retry}</button></p>}
     {kind&&catalog&&<><Pagination page={sourcePage} total={catalog.total} limit={TEMPLATE_LIMIT} disabled={fieldsDisabled} copy={copy} change={p=>{setSourcePage(p);setVersionId('')}}/>{!catalog.items.length&&<p className="assignments-muted">{copy.sourceEmpty}</p>}</>}
     <label className="assignments-field">{copy.date}<input type="date" required value={firstDate} disabled={fieldsDisabled} onChange={e=>setFirstDate(e.target.value)}/></label>
     <label className="assignments-field">{copy.timezone}<input required list="assignment-timezones" maxLength={128} value={zone} disabled={fieldsDisabled} onChange={e=>setZone(e.target.value)}/><datalist id="assignment-timezones">{availableZones.map(x=><option key={x} value={x}/>)}</datalist><span className="assignments-muted">{copy.timezoneHint}</span></label>
     <label className="assignments-field">{copy.early}<input type="number" min={0} max={30} step={1} required value={early} disabled={fieldsDisabled} onChange={e=>setEarly(e.target.value)}/><span className="assignments-muted">{copy.earlyHint}</span></label>
     {outcome&&<p role="alert" className="assignments-error">{message(copy,outcome)}</p>}
     <div className="assignments-actions">
      {uncertain&&<><button className="button button-outline" type="button" disabled={busy||!verified} onClick={()=>void check()}>{copy.checkList}</button><button className="button button-outline" type="button" disabled={busy||!checked} onClick={cancelEditor}>{copy.discardAttempt}</button></>}
      <button className="button button-gold" type="submit" disabled={busy||!ready||uncertain&&(!checked||!attempt)}>{busy?copy.busy:uncertain?copy.retrySame:copy.newAssignment}</button>
      <button className="button button-outline" type="button" disabled={busy||uncertain} onClick={cancelEditor}>{copy.back}</button>
     </div>
    </form></div>}
    <div className="assignments-panel">{!data.items.length?<p>{copy.empty}</p>:<ul className="assignments-list">{data.items.map(item=><li className="assignments-item" key={item.id}>
     <div className="assignments-heading"><h3>{item.source.title}</h3><Availability schedule={item.schedule} copy={copy}/></div><p className="assignments-muted">{item.source.kind==='BUILT_IN'?copy.builtIn+' · '+copy.version+' '+item.source.versionNumber:copy.external}</p>
     <ScheduleMeta schedule={item.schedule} copy={copy}/>
     {item.source.kind==='BUILT_IN'?<p>{copy.visibility}: {item.source.resultVisibility==='FULL'?copy.full:copy.afterReview}</p>:<p className="assignments-muted">{item.source.url}{item.source.sourceNote&&' · '+item.source.sourceNote}</p>}
    </li>)}</ul>}
     <Pagination page={page} total={data.total} limit={ASSIGNMENT_LIMIT} copy={copy} disabled={busy||editor} change={setPage}/>
     <button className="button button-outline" type="button" disabled={busy} onClick={()=>void query.refetch()}>{copy.refresh}</button>
    </div>
   </>}
  </>}
 </section>
}
