import {useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react'
import {useQuery,useQueryClient,type QueryKey} from '@tanstack/react-query'
import {ApiError} from '@/shared/api/http'
import {SESSION_KEY,PSYCHOLOGIST_LOGOUT_KEY} from '@/entities/session'
import {ADMIN_SESSION_KEY,ADMIN_LOGOUT_KEY} from '@/entities/admin-session'
import {
 changeCopyPolicy,copyTemplate,createDraft,createExternalLink,deleteDraft,getTemplateDraft,getTemplateVersion,
 publishDraft,saveDraft,startDraft,previewScoring,verifyTemplateActor,templateKey,templateListOptions,TEMPLATE_LIMIT,
 type SyntheticAnswer,type DraftContent,type DraftTemplate,type PublishedTemplate,type DraftSummary,type ListKind,type TemplateActor
} from '@/entities/test-template'
import {clearTemplateCache} from '@/entities/test-template/templateCache'
import type {Language} from '@/shared/i18n'
import type {ActionFailure,ActionResult} from './actions'
import {templateCopy} from './templateCopy'
type Selection={kind:'draft';id:string}|{kind:'published';id:string}
type Panel={kind:'draft';value:DraftTemplate}|{kind:'published';value:PublishedTemplate}
// A confirmation is bound to the exact saved lifetime revision, never to a mutable editor.
export type DeleteTarget=Pick<DraftSummary,'templateId'|'title'|'scope'|'revision'|'baseVersionId'>
export const accessBoundary=(e:unknown):e is ApiError=>e instanceof ApiError&&(e.status===401||e.status===403||e.status===423||(e.status===409&&e.code==='SESSION_CHANGED'))
function reason(error:unknown):ActionFailure {
 if(!(error instanceof ApiError))return 'uncertain'
 if(error.status===409){
  if(error.code==='SESSION_CHANGED')return 'sessionChanged'
  if(error.code==='DRAFT_EXISTS')return 'draftExists'
  if(error.code==='EXTERNAL_URL_BLOCKED')return 'unavailable'
  if(error.code==='DRAFT_CONFLICT'||error.code==='VERSION_CONFLICT'||error.code==='SCORING_COPY_CONFIRMATION_REQUIRED')return 'conflict'
 }
 if(error.status===401||error.status===403||error.status===423)return 'forbidden'
 if(error.status===404)return 'unavailable'
 if(error.status===422||error.status===400||error.status===413)return 'invalid'
 if(error.status>=500||error.status===429)return 'uncertain'
 return 'failed'
}

export function useTemplateWorkspace({actor,language,verified}:{actor:TemplateActor;language:Language;verified:boolean}){
 const copy=templateCopy[language],admin=actor.role==='ADMIN',client=useQueryClient()
 const sessionKey:QueryKey=admin?ADMIN_SESSION_KEY:SESSION_KEY
 const logoutKey:QueryKey=admin?ADMIN_LOGOUT_KEY:PSYCHOLOGIST_LOGOUT_KEY
 const [catalogMode,setCatalogMode]=useState<'catalog'|'saved'|'blocks'|null>(null),[catalogLocked,setCatalogLocked]=useState(false)
 const [pdfOpen,setPdfOpen]=useState(false)
 const [tab,setTab]=useState<ListKind>('published'),[page,setPage]=useState(1),[epoch,setEpoch]=useState(0)
 const [panel,setPanel]=useState<Panel|null>(null),[readBusy,setReadBusy]=useState(false),[selection,setSelection]=useState<Selection|null>(null)
 const [notice,setNotice]=useState(''),[failure,setFailure]=useState<ActionFailure|null>(null),[unknownWrite,setUnknownWrite]=useState(false),[unknownChecked,setUnknownChecked]=useState(false)
 const [checking,setChecking]=useState(false),[createAllowed,setCreateAllowed]=useState(false)
 const [deleteTarget,setDeleteTarget]=useState<DeleteTarget|null>(null),[deleteIssue,setDeleteIssue]=useState<'conflict'|'failed'|'checkFailed'|null>(null),[unknownDelete,setUnknownDelete]=useState(false)
 const deleteCancel=useRef<HTMLButtonElement>(null),deleteOpener=useRef<HTMLElement|null>(null)
 const checkingRef=useRef(false),live=useRef(false),mounted=useRef(false),writeLock=useRef(false),readLock=useRef(false)
 const privateRead=useRef<AbortController|null>(null),sensitivePanel=useRef(false)
 const [documentReady,setDocumentReady]=useState(()=>!document.hidden),documentGeneration=useRef(0),documentVerified=useRef(!document.hidden),documentCheck=useRef<AbortController|null>(null)
 const heading=useRef<HTMLHeadingElement>(null),panelHeading=useRef<HTMLHeadingElement>(null)
 const key=templateKey(actor)
 const list=useQuery({...templateListOptions(actor,tab,page,epoch),enabled:verified&&!checking&&documentReady&&!catalogMode&&!pdfOpen})
 const [writeBusy,setWriteBusy]=useState(false)
 const privacyBlocked=!verified||checking||!documentReady||accessBoundary(list.error)
 const ready=!catalogMode&&!privacyBlocked&&list.isSuccess&&!list.isFetching
 useLayoutEffect(()=>{sensitivePanel.current=!!panel?.value.scoringPlan},[panel])
 useLayoutEffect(()=>{if(deleteTarget&&!privacyBlocked)deleteCancel.current?.focus()},[deleteTarget,privacyBlocked])
 useEffect(()=>{if(!verified)queueMicrotask(()=>{setDeleteTarget(null);deleteOpener.current=null;setUnknownChecked(false)})},[verified])
 useLayoutEffect(()=>{if(panel?.kind==='published'&&!privacyBlocked)panelHeading.current?.focus()},[panel,privacyBlocked])
 const busy=writeBusy||readBusy
 useLayoutEffect(()=>{live.current=ready;return()=>{live.current=false}},[ready])
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;privateRead.current?.abort();documentCheck.current?.abort()}},[])
 const recheck=useCallback(async()=>{
  if(checkingRef.current)return
  checkingRef.current=true;live.current=false;setNotice('');setDeleteTarget(null);deleteOpener.current=null;setChecking(true)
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
   documentGeneration.current++;documentVerified.current=false;live.current=false;setDocumentReady(false);setDeleteTarget(null);deleteOpener.current=null;setUnknownChecked(false)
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
 function switchTab(kind:ListKind){setTab(kind);setPage(1);setNotice('');setFailure(null);setSelection(null);setDeleteIssue(null)}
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
 function chooseDelete(item:DraftSummary,opener:HTMLElement){
  if(!canAct()||busy||panel||unknownWrite||deleteTarget||item.scope!==(admin?'GLOBAL':'PERSONAL'))return
  deleteOpener.current=opener
  setNotice('');setFailure(null);setDeleteIssue(null);setSelection(null)
  setDeleteTarget({templateId:item.templateId,title:item.title,scope:item.scope,revision:item.revision,baseVersionId:item.baseVersionId})
 }
 function cancelDelete(){
  if(writeLock.current)return
  const opener=deleteOpener.current,generation=documentGeneration.current
  deleteOpener.current=null;setDeleteTarget(null)
  requestAnimationFrame(()=>{if(mounted.current&&generation===documentGeneration.current&&documentVerified.current){if(opener?.isConnected&&!opener.matches(':disabled'))opener.focus();else heading.current?.focus()}})
 }
 async function confirmDelete(){
  const selected=deleteTarget
  if(!selected||!canAct()||busy||writeLock.current||panel||unknownWrite)return
  const before=list.data
  const current=before?.kind==='drafts'?before.items.find(item=>item.templateId===selected.templateId):null
  if(!current||current.revision!==selected.revision||current.baseVersionId!==selected.baseVersionId||current.scope!==selected.scope){
   setDeleteTarget(null);deleteOpener.current=null;setDeleteIssue('conflict');refreshList();heading.current?.focus();return
  }
  const generation=documentGeneration.current
  setDeleteIssue(null);setFailure(null);setNotice('')
  const result=await write(async()=>{
   const same=await verifyTemplateActor(actor,AbortSignal.timeout(15000))
   if(!same)throw new ApiError(409,'SESSION_CHANGED')
   if(generation!==documentGeneration.current||!canAct())throw new Error('Draft deletion retired')
   const receipt=await deleteDraft(actor,selected.templateId,selected.revision,selected.baseVersionId,AbortSignal.timeout(15000))
   if(generation!==documentGeneration.current)throw new Error('Draft deletion retired')
   if(!await verifyTemplateActor(actor,AbortSignal.timeout(15000))){if(mounted.current)await recheck();throw new Error('Deletion receipt not verified in current session')}
   return receipt
  })
  if(!mounted.current)return
  setDeleteTarget(null);deleteOpener.current=null
  if(result.ok){
   setNotice(copy.draftDeleted)
   const remaining=Math.max(0,(before?.total??1)-1)
   setPage(p=>Math.min(p,Math.max(1,Math.ceil(remaining/TEMPLATE_LIMIT))))
   refreshList();heading.current?.focus()
  }else if(result.reason==='uncertain'){
   setUnknownDelete(true);setUnknownWrite(true);setUnknownChecked(false)
   refreshList();heading.current?.focus()
  }else if(result.reason==='conflict'||result.reason==='unavailable'){
   setDeleteIssue('conflict');refreshList();heading.current?.focus()
  }else{
   if(result.reason==='sessionChanged'||result.reason==='forbidden')setFailure(result.reason)
   else setDeleteIssue('failed')
   refreshList();heading.current?.focus()
  }
 }
 async function checkUnknownDeletion(){
  if(busy||readLock.current||!documentVerified.current||document.hidden||checkingRef.current)return
  readLock.current=true;setReadBusy(true);setUnknownChecked(false);setDeleteIssue(null)
  const generation=documentGeneration.current
  try{
   if(!await verifyTemplateActor(actor,AbortSignal.timeout(15000))){if(mounted.current&&generation===documentGeneration.current){setDeleteIssue('checkFailed');await recheck()}return}
   if(!mounted.current||generation!==documentGeneration.current||document.hidden)return
   const refreshed=await list.refetch()
   if(!mounted.current||generation!==documentGeneration.current||document.hidden)return
   const same=await verifyTemplateActor(actor,AbortSignal.timeout(15000))
   if(!mounted.current||generation!==documentGeneration.current||document.hidden)return
   if(!same){setDeleteIssue('checkFailed');await recheck();return}
   if(!refreshed.isSuccess||client.getQueryData<{id:string}|null>(sessionKey)?.id!==actor.id){setDeleteIssue('checkFailed');return}
   const latest=refreshed.data
   if(latest.kind==='drafts'&&page>Math.max(1,Math.ceil(latest.total/TEMPLATE_LIMIT))){
    setPage(Math.max(1,Math.ceil(latest.total/TEMPLATE_LIMIT)));return
   }
   setUnknownChecked(true)
  }catch{
   if(mounted.current&&generation===documentGeneration.current)setDeleteIssue('checkFailed')
  }finally{readLock.current=false;if(mounted.current)setReadBusy(false)}
 }
 const noAction=!ready||busy||!!panel||!!deleteTarget||unknownWrite
 const data=ready?list.data:undefined
 const pageCount=data?Math.min(10000,Math.max(1,Math.ceil(data.total/TEMPLATE_LIMIT))):1
 function showTemplateTab(kind:ListKind){setCatalogMode(null);switchTab(kind)}
 function showCatalog(mode:'catalog'|'saved'|'blocks'){setCatalogMode(mode)}
 function openPdf(){setPdfOpen(true)}
 function closePdf(){setPdfOpen(false);refreshList();heading.current?.focus()}
 function acceptPdfDraft(draft:DraftTemplate){setPdfOpen(false);setTab('drafts');setPage(1);setPanel({kind:'draft',value:draft});refreshList()}
 function retryList(){checkingRef.current=false;void list.refetch()}
 function checkUnknownWrite(){if(unknownDelete){void checkUnknownDeletion();return}setUnknownChecked(false);void list.refetch().then(result=>{if(result.isSuccess)setUnknownChecked(true)})}
 function acceptUnknownWrite(){setUnknownWrite(false);setUnknownChecked(false);setUnknownDelete(false);setDeleteIssue(null);heading.current?.focus()}
 function createEmptyDraft(){void create(()=>createDraft(actor,createAllowed))}
 function editTemplate(templateId:string,versionId:string){void create(()=>startDraft(actor,templateId,versionId))}
 function copySharedTemplate(versionId:string){void create(()=>copyTemplate(actor,versionId))}
 function markPrivateChanged(value:boolean){sensitivePanel.current=value}
 function reloadDraft(){if(panel?.kind!=='draft')return Promise.resolve({ok:false,reason:'unavailable'} as const);return read(signal=>getTemplateDraft(actor,panel.value.templateId,signal))}
 return {copy,admin,catalogMode,catalogLocked,setCatalogLocked,pdfOpen,tab,page,setPage,panel,readBusy,selection,notice,failure,unknownWrite,unknownChecked,checking,createAllowed,setCreateAllowed,deleteTarget,deleteIssue,unknownDelete,deleteCancel,heading,panelHeading,list,writeBusy,privacyBlocked,ready,busy,recheck,clearPanel,open,policy,external,save,runPreview,publish,chooseDelete,cancelDelete,confirmDelete,noAction,data,pageCount,showTemplateTab,showCatalog,openPdf,closePdf,acceptPdfDraft,retryList,checkUnknownWrite,acceptUnknownWrite,createEmptyDraft,editTemplate,copySharedTemplate,markPrivateChanged,reloadDraft}
}
