import { useCallback,useEffect,useLayoutEffect,useRef,useState,type FormEvent,type ReactNode } from 'react'
import { useQuery,useQueryClient,type QueryKey } from '@tanstack/react-query'
import { ApiError } from '@/shared/api/http'
import { SESSION_KEY,PSYCHOLOGIST_LOGOUT_KEY } from '@/entities/session'
import { ADMIN_SESSION_KEY,ADMIN_LOGOUT_KEY } from '@/entities/admin-session'
import {
 changeCopyPolicy,copyTemplate,createDraft,createExternalLink,externalInputSchema,getTemplateDraft,getTemplateVersion,
 publishDraft,saveDraft,startDraft,previewScoring,verifyTemplateActor,templateKey,templateListOptions,TEMPLATE_LIMIT,
 type SyntheticAnswer,type DraftContent,type DraftTemplate,type PublishedTemplate,type PublishedSummary,type DraftSummary,type ListKind,type TemplateActor,type ExternalLink
} from '@/entities/test-template'
import { clearTemplateCache } from '@/entities/test-template/templateCache'
import type { Language } from '@/shared/i18n'
import { TemplateEditor } from './TemplateEditor'
import { errorCopy,type ActionFailure,type ActionResult } from '../model/actions'
import { TemplatePreview } from './TemplatePreview'
import {ScoringEditor} from './ScoringEditor'
import { templateCopy,type TemplateCopy } from '../model/templateCopy'
import '../testTemplates.css'

type Selection={kind:'draft';id:string}|{kind:'published';id:string}
type Panel={kind:'draft';value:DraftTemplate}|{kind:'published';value:PublishedTemplate}
const accessBoundary=(e:unknown):e is ApiError=>e instanceof ApiError&&(e.status===401||e.status===403||(e.status===409&&e.code==='SESSION_CHANGED'))
function reason(error:unknown):ActionFailure {
 if(!(error instanceof ApiError))return 'uncertain'
 if(error.status===409){
  if(error.code==='SESSION_CHANGED')return 'sessionChanged'
  if(error.code==='DRAFT_EXISTS')return 'draftExists'
  if(error.code==='DRAFT_CONFLICT'||error.code==='VERSION_CONFLICT'||error.code==='SCORING_COPY_CONFIRMATION_REQUIRED')return 'conflict'
 }
 if(error.status===401||error.status===403)return 'forbidden'
 if(error.status===404)return 'unavailable'
 if(error.status===422||error.status===400||error.status===413)return 'invalid'
 if(error.status>=500)return 'uncertain'
 return 'failed'
}

function ExternalForm({copy,busy,ready,save}:{copy:TemplateCopy;busy:boolean;ready:boolean;save:(input:{title:string;url:string;sourceNote:string})=>Promise<ActionResult<ExternalLink>>}){
 const [title,setTitle]=useState(''),[url,setUrl]=useState(''),[sourceNote,setSourceNote]=useState('')
 const [error,setError]=useState('')
 const lock=useRef(false)
 async function submit(event:FormEvent){
  event.preventDefault();if(lock.current||busy||!ready)return
  const parsed=externalInputSchema.safeParse({title,url,sourceNote})
  if(!parsed.success){setError(copy.invalidLink);return}
  lock.current=true;setError('')
  try{const result=await save(parsed.data);if(result.ok){setTitle('');setUrl('');setSourceNote('')}else setError(errorCopy(copy,result.reason))}finally{lock.current=false}
 }
 return <form className="test-templates-panel test-templates-form" onSubmit={e=>void submit(e)} noValidate aria-busy={busy}>
  <p className="test-templates-muted">{copy.externalIntro}</p>
  <label className="test-templates-field">{copy.name}<input required value={title} maxLength={200} disabled={busy} onChange={e=>setTitle(e.currentTarget.value)}/></label>
  <label className="test-templates-field">{copy.url}<input type="url" required value={url} maxLength={2048} disabled={busy} onChange={e=>setUrl(e.currentTarget.value)}/></label>
  <label className="test-templates-field">{copy.sourceNote}<textarea value={sourceNote} maxLength={500} disabled={busy} rows={2} onChange={e=>setSourceNote(e.currentTarget.value)}/></label>
  {error&&<p role="alert" className="test-templates-error">{error}</p>}<button type="submit" className="button button-gold" disabled={busy||!ready}>{busy?copy.working:copy.saveLink}</button>
 </form>
}
function Card({item,copy,children}:{item:DraftSummary|PublishedSummary;copy:TemplateCopy;children:ReactNode}){
 return <li className="test-templates-card"><div className="test-templates-card-heading"><h3>{item.title||copy.untitled}</h3><span className="test-templates-badge">{item.scope==='GLOBAL'?copy.globalLabel:copy.personalLabel}</span></div>
   <p className="test-templates-meta">{'versionNumber'in item?copy.version+' '+item.versionNumber:copy.revision+' '+item.revision} · {copy.count}: {item.questionCount} · {item.kind==='SCORED'?copy.scored:copy.unscored}</p>
   {item.author&&<p>{item.author}</p>}{item.scope==='GLOBAL'&&<p className="test-templates-muted">{item.copyAllowed?copy.copyAllowed:copy.copyDenied}</p>}
   {item.sourceVersionId&&<p className="test-templates-muted">{copy.source}</p>}
   <div className="test-templates-actions">{children}</div>
 </li>
}

export function TemplateWorkspace({actor,language,verified}:{actor:TemplateActor;language:Language;verified:boolean}){
 const copy=templateCopy[language],admin=actor.role==='ADMIN',client=useQueryClient()
 const sessionKey:QueryKey=admin?ADMIN_SESSION_KEY:SESSION_KEY
 const logoutKey:QueryKey=admin?ADMIN_LOGOUT_KEY:PSYCHOLOGIST_LOGOUT_KEY
 const [tab,setTab]=useState<ListKind>('published'),[page,setPage]=useState(1),[epoch,setEpoch]=useState(0)
 const [panel,setPanel]=useState<Panel|null>(null),[readBusy,setReadBusy]=useState(false),[selection,setSelection]=useState<Selection|null>(null)
 const [notice,setNotice]=useState(''),[failure,setFailure]=useState<ActionFailure|null>(null),[unknownWrite,setUnknownWrite]=useState(false),[unknownChecked,setUnknownChecked]=useState(false)
 const [checking,setChecking]=useState(false),[createAllowed,setCreateAllowed]=useState(false)
 const checkingRef=useRef(false),live=useRef(false),mounted=useRef(false),writeLock=useRef(false),readLock=useRef(false)
 const privateRead=useRef<AbortController|null>(null),sensitivePanel=useRef(false)
 const [documentReady,setDocumentReady]=useState(()=>!document.hidden),documentGeneration=useRef(0),documentVerified=useRef(!document.hidden),documentCheck=useRef<AbortController|null>(null)
 const heading=useRef<HTMLHeadingElement>(null),panelHeading=useRef<HTMLHeadingElement>(null)
 const key=templateKey(actor)
 const list=useQuery({...templateListOptions(actor,tab,page,epoch),enabled:verified&&!checking&&documentReady})
 const [writeBusy,setWriteBusy]=useState(false)
 const privacyBlocked=!verified||checking||!documentReady||accessBoundary(list.error)
 const ready=!privacyBlocked&&list.isSuccess&&!list.isFetching
 useLayoutEffect(()=>{sensitivePanel.current=!!panel?.value.scoringPlan},[panel])
 useLayoutEffect(()=>{if(panel?.kind==='published'&&!privacyBlocked)panelHeading.current?.focus()},[panel,privacyBlocked])
 const busy=writeBusy||readBusy
 useLayoutEffect(()=>{live.current=ready;return()=>{live.current=false}},[ready])
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;privateRead.current?.abort();documentCheck.current?.abort()}},[])
 const recheck=useCallback(async()=>{
  if(checkingRef.current)return
  checkingRef.current=true;live.current=false;setNotice('');setChecking(true)
  try{
   await clearTemplateCache(client,actor.role)
   await client.invalidateQueries({queryKey:actor.role==='ADMIN'?ADMIN_SESSION_KEY:SESSION_KEY})
  }finally{
   const currentKey=actor.role==='ADMIN'?ADMIN_SESSION_KEY:SESSION_KEY
   if(mounted.current&&client.getQueryState(currentKey)?.status==='success'&&client.getQueryData<{id:string}|null>(currentKey)?.id===actor.id){
    setEpoch(e=>e+1);setChecking(false)
   }
  }
 },[actor.id,actor.role,client])
 useEffect(()=>{
  if(list.isSuccess&&!list.isFetching&&!checking)checkingRef.current=false
  if(accessBoundary(list.error))void recheck()
 },[list.error,list.isSuccess,list.isFetching,checking,recheck])
 useEffect(()=>{
  function retire(clear:boolean){
   documentGeneration.current++;documentVerified.current=false;live.current=false;setDocumentReady(false)
   documentCheck.current?.abort();documentCheck.current=null;privateRead.current?.abort()
   if(clear||sensitivePanel.current){setPanel(null);setSelection(null);setNotice(copy.privateRetired);void clearTemplateCache(client,actor.role)}
  }
  async function restore(){
   retire(false)
   if(document.hidden)return
   const generation=documentGeneration.current,controller=new AbortController();documentCheck.current=controller
   const same=await verifyTemplateActor({id:actor.id,role:actor.role},controller.signal)
   if(!mounted.current||controller.signal.aborted||generation!==documentGeneration.current||document.hidden)return
   documentCheck.current=null
   if(!same){setPanel(null);setSelection(null);setNotice(copy.privateRetired);await clearTemplateCache(client,actor.role);await client.invalidateQueries({queryKey:actor.role==='ADMIN'?ADMIN_SESSION_KEY:SESSION_KEY});return}
   documentVerified.current=true;setDocumentReady(true)
  }
  const visibility=()=>{if(document.hidden)retire(false);else void restore()}
  const pagehide=()=>retire(true)
  const focus=()=>void restore()
  const pageshow=()=>void restore()
  document.addEventListener('visibilitychange',visibility);window.addEventListener('pagehide',pagehide);window.addEventListener('pageshow',pageshow);window.addEventListener('focus',focus)
  return ()=>{documentCheck.current?.abort();document.removeEventListener('visibilitychange',visibility);window.removeEventListener('pagehide',pagehide);window.removeEventListener('pageshow',pageshow);window.removeEventListener('focus',focus)}
 },[actor.id,actor.role,client,copy.privateRetired])
 function canAct(){return mounted.current&&live.current&&documentVerified.current&&!document.hidden&&!checkingRef.current&&client.isMutating({mutationKey:logoutKey,exact:true})===0&&
  client.getQueryState(sessionKey)?.fetchStatus==='idle'&&client.getQueryData<{id:string}|null>(sessionKey)?.id===actor.id}
 function clearPanel(){setPanel(null);setSelection(null);heading.current?.focus()}
 function refreshList(){void client.invalidateQueries({queryKey:[...key,'list']})}
 function switchTab(kind:ListKind){setTab(kind);setPage(1);setNotice('');setFailure(null);setSelection(null)}
 async function write<T extends object>(work:()=>Promise<T>):Promise<ActionResult<T>>{
  if(!canAct()||writeLock.current)return {ok:false,reason:'forbidden'}
  writeLock.current=true;setWriteBusy(true);const generation=documentGeneration.current
  try{
   const value=await work()
   if(generation!==documentGeneration.current)return {ok:false,reason:'uncertain'}
   if(value&&'scoringPlan' in value){const same=await verifyTemplateActor(actor);if(generation!==documentGeneration.current)return {ok:false,reason:'uncertain'};if(!same||document.hidden){setPanel(null);await recheck();return {ok:false,reason:'sessionChanged'}}}
   if(generation!==documentGeneration.current||!canAct()||!value)return {ok:false,reason:'uncertain'}
   return {ok:true,value}
  }catch(error){
   if(accessBoundary(error)){
    if(mounted.current&&client.isMutating({mutationKey:logoutKey,exact:true})===0)await recheck()

    return {ok:false,reason:reason(error)}
   }
   return {ok:false,reason:canAct()?reason(error):'uncertain'}
  }finally{writeLock.current=false;if(mounted.current)setWriteBusy(false)}
 }
 async function read<T extends object>(get:(signal:AbortSignal)=>Promise<T>):Promise<ActionResult<T>>{
  if(!canAct()||readLock.current)return {ok:false,reason:'forbidden'}
  readLock.current=true;setReadBusy(true);const controller=new AbortController();privateRead.current=controller;const generation=documentGeneration.current
  try{
   const value=await get(controller.signal)
   if(controller.signal.aborted||generation!==documentGeneration.current)return {ok:false,reason:'sessionChanged'}
   if('scoringPlan' in value){const same=await verifyTemplateActor(actor,controller.signal);if(controller.signal.aborted||generation!==documentGeneration.current)return {ok:false,reason:'sessionChanged'};if(!same||document.hidden){setPanel(null);await recheck();return {ok:false,reason:'sessionChanged'}}}
   return generation===documentGeneration.current&&!controller.signal.aborted&&canAct()?{ok:true,value}:{ok:false,reason:'sessionChanged'}
  }catch(error){
   if(accessBoundary(error)&&mounted.current)await recheck()
   return {ok:false,reason:reason(error)==='uncertain'?'loadFailed':reason(error)}
  }finally{readLock.current=false;if(privateRead.current===controller)privateRead.current=null;if(mounted.current)setReadBusy(false)}
 }
 async function open(selected:Selection){
  setSelection(selected);setFailure(null);setNotice('')
  if(selected.kind==='draft'){
   const result=await read(signal=>getTemplateDraft(actor,selected.id,signal))
   if(result.ok){setPanel({kind:'draft',value:result.value});setSelection(null)}else setFailure(result.reason)
  }else{
   const result=await read(signal=>getTemplateVersion(actor,selected.id,signal))
   if(result.ok){setPanel({kind:'published',value:result.value});setSelection(null)}else setFailure(result.reason)
  }
 }
 async function create(work:()=>Promise<DraftTemplate>){
  setFailure(null);setNotice('')
  const result=await write(work)
  if(result.ok){setTab('drafts');setPage(1);setPanel({kind:'draft',value:result.value});setSelection(null);setNotice(copy.draftCreated);refreshList()}
  else{setFailure(result.reason);if(result.reason==='uncertain'){setTab('drafts');setPage(1);setUnknownWrite(true);setUnknownChecked(false)};if(result.reason==='conflict'||result.reason==='draftExists'||result.reason==='unavailable')refreshList()}
 }
 async function policy(id:string,allowed:boolean){
  setFailure(null);setNotice('')
  const result=await write(()=>changeCopyPolicy(actor,id,allowed))
  if(result.ok){setNotice(copy.policySaved);refreshList()}else{setFailure(result.reason);if(result.reason==='uncertain'){setUnknownWrite(true);setUnknownChecked(false)};refreshList()}
 }
 async function external(input:{title:string;url:string;sourceNote:string}){
  const result=await write(()=>createExternalLink(actor,input))
  if(result.ok){setNotice(copy.linkSaved);setPage(1);refreshList()}else if(result.reason==='uncertain'){setUnknownWrite(true);setUnknownChecked(false)}
  return result
 }
 async function save(revision:number,baseVersionId:string|null,content:DraftContent){
  if(panel?.kind!=='draft')return {ok:false,reason:'unavailable'} as const
  const result=await write(()=>saveDraft(actor,panel.value.templateId,revision,baseVersionId,content))
  if(result.ok){refreshList()}
  return result
 }
 async function runPreview(revision:number,baseVersionId:string|null,answers:SyntheticAnswer[],signal:AbortSignal){
  if(panel?.kind!=='draft'||!canAct()||signal.aborted)return {ok:false,reason:'forbidden'} as const
  try{const value=await previewScoring(actor,panel.value.templateId,revision,baseVersionId,answers,signal)
   if(!signal.aborted&&!await verifyTemplateActor(actor,signal)){setPanel(null);await recheck();return {ok:false,reason:'sessionChanged'} as const}
   return canAct()&&!signal.aborted&&!document.hidden?{ok:true,value} as const:{ok:false,reason:'forbidden'} as const
  }catch(error){if(accessBoundary(error)&&mounted.current&&!signal.aborted)await recheck();return {ok:false,reason:reason(error)} as const}
 }
 async function publish(revision:number,baseVersionId:string|null,confirmScoringCopyAllowed?:true){
  if(panel?.kind!=='draft')return {ok:false,reason:'unavailable'} as const
  const result=await write(()=>publishDraft(actor,panel.value.templateId,revision,baseVersionId,confirmScoringCopyAllowed))
  if(result.ok){clearPanel();setTab('published');setPage(1);setNotice(copy.publishedOk);refreshList()}
  return result
 }
 const noAction=!ready||busy||!!panel||unknownWrite
 const data=ready?list.data:undefined
 const pageCount=data?Math.min(10000,Math.max(1,Math.ceil(data.total/TEMPLATE_LIMIT))):1
 const cardPolicy=(item:DraftSummary|PublishedSummary)=>admin&&<button type="button" className="button button-outline" disabled={noAction} onClick={()=>void policy(item.templateId,!item.copyAllowed)}>{item.copyAllowed?copy.denyCopy:copy.allowCopy}</button>
 return <div className="test-templates-workspace">
  <div className="test-templates-heading"><div><h1 ref={heading} tabIndex={-1}>{admin?copy.adminTitle:copy.title}</h1><p className="test-templates-muted">{copy.intro}</p></div></div>
  <div className="test-templates-subnav" role="group" aria-label={copy.title}>
   {(['published','drafts',...(!admin?['external' as const]:[])] as ListKind[]).map(kind=>
    <button type="button" className="button button-outline" key={kind} aria-pressed={tab===kind} disabled={busy||!!panel||privacyBlocked||unknownWrite} onClick={()=>switchTab(kind)}>{copy[kind]}</button>)}
  </div>
  {!privacyBlocked&&notice&&<p role="status" className="test-templates-status">{notice}</p>}
  {!privacyBlocked&&failure&&<p role="alert" className="test-templates-error">{errorCopy(copy,failure)}</p>}
  {!privacyBlocked&&selection&&failure&&<button type="button" className="button button-outline" disabled={busy||!ready} onClick={()=>void open(selection)}>{copy.retry}</button>}
  {!privacyBlocked&&unknownWrite&&<div className="test-templates-actions"><p role="alert">{copy.uncertain}</p><button type="button" className="button button-outline" disabled={busy} onClick={()=>{setUnknownChecked(false);void list.refetch().then(result=>{if(result.isSuccess)setUnknownChecked(true)})}}>{copy.refresh}</button><button type="button" className="button button-outline" disabled={!ready||busy||!unknownChecked} onClick={()=>{setUnknownWrite(false);setUnknownChecked(false)}}>{copy.confirmChecked}</button></div>}
  {panel&&<div hidden={privacyBlocked}>
    {panel.kind==='draft'?<TemplateEditor key={panel.value.templateId} initial={panel.value} copy={copy} busy={busy} ready={ready}
      save={save} publish={publish} runPreview={runPreview} privateChanged={value=>{sensitivePanel.current=value}} reload={()=>read(signal=>getTemplateDraft(actor,panel.value.templateId,signal))} close={clearPanel}/>:
     <section className="test-templates-panel"><div className="test-templates-card-heading"><h2 ref={panelHeading} tabIndex={-1}>{panel.value.title}</h2><button type="button" className="button button-outline" onClick={clearPanel}>{copy.close}</button></div>
      <p className="test-templates-meta">{copy.version} {panel.value.versionNumber} · {panel.value.kind==='SCORED'?copy.scored:copy.unscored}</p><p>{panel.value.author}</p><TemplatePreview copy={copy} content={panel.value}/>{panel.value.scoringPlan&&<><ScoringEditor plan={{schemaVersion:1,scales:panel.value.scoringPlan.scales}} questions={panel.value.questions} copy={copy} busy change={()=>{}}/><button type="button" className="button button-outline" disabled={busy||!ready} onClick={()=>void create(()=>startDraft(actor,panel.value.templateId,panel.value.versionId))}>{copy.edit}</button></>}
     </section>}
   </div>}
  {(list.isPending||list.isFetching||checking||!verified||readBusy)&&<p role="status" className="test-templates-muted">{copy.loading}</p>}
  {verified&&!checking&&list.isError&&!list.isFetching&&<p role="alert" className="test-templates-error">{accessBoundary(list.error)?copy.sessionChanged:copy.loadError}{' '}<button type="button" className="button button-outline" onClick={()=>{checkingRef.current=false;void list.refetch()}}>{copy.retry}</button></p>}
  {data&&<>
   {tab!=='external'&&<div className="test-templates-actions">
    {admin&&<label className="test-templates-check"><input type="checkbox" checked={createAllowed} disabled={noAction} onChange={e=>setCreateAllowed(e.currentTarget.checked)}/>{copy.createWithPolicy}</label>}
    <button type="button" className="button button-gold" disabled={noAction} onClick={()=>void create(()=>createDraft(actor,createAllowed))}>{copy.create}</button>
   </div>}
   {data.kind==='published'&&<div className="test-templates-grid">{(admin?['GLOBAL' as const]:['GLOBAL','PERSONAL'] as const).map(scope=><section className="test-templates-panel" key={scope}>
     <h2>{scope==='GLOBAL'?copy.shared:copy.personal}</h2>
     {data.items.filter(item=>item.scope===scope).length===0?<p>{copy.noItems}</p>:<ul className="test-templates-list">{data.items.filter(item=>item.scope===scope).map(item=><Card item={item} copy={copy} key={item.templateId}>
      <button type="button" className="button button-outline" disabled={noAction} onClick={()=>void open({kind:'published',id:item.versionId})}>{copy.open}</button>
      {((admin&&item.kind==='UNSCORED')||item.scope==='PERSONAL')&&<button type="button" className="button button-outline" disabled={noAction} onClick={()=>void create(()=>startDraft(actor,item.templateId,item.versionId))}>{copy.edit}</button>}
      {!admin&&item.scope==='GLOBAL'&&item.copyAllowed&&<button type="button" className="button button-outline" disabled={noAction} onClick={()=>void create(()=>copyTemplate(actor,item.versionId))}>{copy.copy}</button>}
      {cardPolicy(item)}
     </Card>)}</ul>}
   </section>)}</div>}
   {data.kind==='drafts'&&<section className="test-templates-panel"><h2>{copy.drafts}</h2>{!data.items.length?<p>{copy.noItems}</p>:<ul className="test-templates-list">
    {data.items.map(item=><Card item={item} copy={copy} key={item.templateId}><button type="button" className="button button-outline" disabled={noAction} onClick={()=>void open({kind:'draft',id:item.templateId})}>{copy.open}</button>{cardPolicy(item)}</Card>)}
   </ul>}</section>}
   {data.kind==='external'&&<><ExternalForm copy={copy} busy={busy} ready={!noAction} save={external}/>
    <section className="test-templates-panel"><h2>{copy.external}</h2>{!data.items.length?<p>{copy.noItems}</p>:<ul className="test-templates-list">{data.items.map(link=><li key={link.id} className="test-templates-card">
      <h3>{link.title}</h3><p className="test-templates-meta">{link.url}</p>{link.sourceNote&&<p>{link.sourceNote}</p>}
      <a href={link.url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">{copy.openLink}</a>
    </li>)}</ul>}</section>
   </>}
   <div className="test-templates-pagination" role="group" aria-label={copy.page}><span>{copy.total}: {data.total}</span><button type="button" className="button button-outline" disabled={page===1||busy||!!panel} onClick={()=>setPage(p=>Math.max(1,p-1))}>{copy.previous}</button><span>{copy.page} {page} / {Math.max(pageCount,page)}</span><button type="button" className="button button-outline" disabled={page>=pageCount||busy||!!panel} onClick={()=>setPage(p=>p+1)}>{copy.next}</button></div>
  </>}
 </div>
}
