import {useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react'
import {flushSync} from 'react-dom'
import {ApiError,ProtocolError} from '@/shared/api/http'
import {verifyCatalogActor,getPsychCatalog,getSavedTests} from '@/entities/external-test-catalog'
import {getPublishedTemplates,getExternalLinks} from '@/entities/test-template'
import {getStageTransition} from '@/entities/stage-transition/api/stageTransitionApi'
import {getClientCard} from '@/entities/client-card'
import {getPsychAssignments} from '@/entities/assignment'
import {assignmentBundleInputSchema,createAssignmentBundle,type AssignmentBundleInput,type BundleReceipt} from '@/entities/assignment/api/assignmentBundleApi'
import {buildBundleRow,candidateKey,createRow,type BundleCandidate,type BundleField,type BundleRow} from './bundleDraft'
type Kind='BUILT_IN'|'EXTERNAL'|'SAVED'|'PERSONAL_LINKS'
type State='ready'|'review'|'committing'|'uncertain'|'retired'|'error'|'done'
type Failure='invalid'|'conflict'|'uncertain'|'load'|null
type Stage={title:string;revision:number;id:string;protocolVersionId:string;cardNumber:number}
type Catalog={kind:Kind;page:number;total:number;items:BundleCandidate[];status:'loading'|'ready'|'error'}
const blankCatalog=(kind:Kind='BUILT_IN',page=1):Catalog=>({kind,page,total:0,items:[],status:'loading'})
const auth=(e:unknown)=>e instanceof ApiError&&(e.status===401||e.status===403||e.status===423||e.code==='SESSION_CHANGED')
const detected=(()=>{try{return Intl.DateTimeFormat().resolvedOptions().timeZone}catch{return 'UTC'}})()
const availableZones=[...new Set(['UTC',detected,'Europe/Chisinau','Europe/Bucharest','Europe/Warsaw','Europe/Berlin','Europe/London','America/New_York','Asia/Almaty'])]
export function useAssignmentBundle(actorId:string,cardId:string,verified:boolean,accessBoundary:()=>void,onClose:()=>void,onCommitted:()=>void){
 const [state,setState]=useState<State>('ready'),[rows,setRows]=useState<BundleRow[]>([]),[catalog,setCatalog]=useState<Catalog>(()=>blankCatalog())
 const [stage,setStage]=useState<Stage|null>(null),[error,setError]=useState<Failure>(null),[checking,setChecking]=useState(false),[checked,setChecked]=useState(false),[receipt,setReceipt]=useState<BundleReceipt|null>(null)
 const [epoch,setEpoch]=useState(0),[previousVerified,setPreviousVerified]=useState(verified)
 const pending=useRef<AssignmentBundleInput|null>(null),reviewed=useRef<AssignmentBundleInput|null>(null),active=useRef<AbortController|null>(null),catalogRead=useRef<AbortController|null>(null),generation=useRef(0),live=useRef(false),verifiedRef=useRef(verified),boundaryRef=useRef(accessBoundary),committedRef=useRef(onCommitted)
 useLayoutEffect(()=>{verifiedRef.current=verified;boundaryRef.current=accessBoundary;committedRef.current=onCommitted},[verified,accessBoundary,onCommitted])
 const stop=useCallback(()=>{generation.current++;active.current?.abort();catalogRead.current?.abort();active.current=null;catalogRead.current=null},[])
 const retire=useCallback((keep:boolean)=>{stop();setRows([]);setStage(null);setReceipt(null);setChecking(false);setChecked(false);reviewed.current=null;if(!keep)pending.current=null;setState(pending.current?'uncertain':'retired');setError(pending.current?'uncertain':null);setCatalog(blankCatalog())},[stop])
 if(previousVerified!==verified){setPreviousVerified(verified);if(!verified){setRows([]);setStage(null);setReceipt(null);setChecking(false);setChecked(false);setState(state==='committing'||state==='uncertain'?'uncertain':'retired');setError(state==='committing'||state==='uncertain'?'uncertain':null);setCatalog(blankCatalog())}}
 useLayoutEffect(()=>{if(!verified){stop();reviewed.current=null}},[verified,stop])
 useEffect(()=>{
  live.current=true
  const hide=()=>flushSync(()=>retire(true))
  const visible=()=>{if(document.hidden)hide();else hide()}
  const show=(e:PageTransitionEvent)=>{if(e.persisted)hide()}
  window.addEventListener('focus',hide);window.addEventListener('pagehide',hide);window.addEventListener('pageshow',show);document.addEventListener('visibilitychange',visible)
  return()=>{live.current=false;stop();window.removeEventListener('focus',hide);window.removeEventListener('pagehide',hide);window.removeEventListener('pageshow',show);document.removeEventListener('visibilitychange',visible)}
 },[retire,stop])
 const actor={role:'PSYCHOLOGIST' as const,id:actorId}
 async function own(signal:AbortSignal){
  await verifyCatalogActor(actor,signal)
  const card=await getClientCard(actorId,cardId,signal)
  await verifyCatalogActor(actor,signal)
  if(card.invitation.status!=='CONSUMED')throw new ApiError(404,'NOT_FOUND')
  return card
 }
 async function currentStage(signal:AbortSignal):Promise<Stage>{
  const card=await own(signal),ctx=await getStageTransition(actorId,cardId,signal)
  await verifyCatalogActor(actor,signal)
  if(ctx.protocolVersionId!==card.protocolVersionId||ctx.currentStageId!==card.stageId)throw new ApiError(409,'STAGE_TRANSITION_CONFLICT')
  const selected=ctx.stages.find(x=>x.id===ctx.currentStageId)
  if(!selected)throw new ProtocolError()
  return {title:selected.title,id:selected.id,protocolVersionId:ctx.protocolVersionId,revision:ctx.stageRevision,cardNumber:card.number}
 }
 useEffect(()=>{
  if(!verified||state!=='ready'||document.hidden)return
  const controller=new AbortController();catalogRead.current=controller;const token=generation.current
  const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(20000)])
  const valid=()=>live.current&&verifiedRef.current&&generation.current===token&&!controller.signal.aborted&&!document.hidden
  const a={role:'PSYCHOLOGIST' as const,id:actorId}
  void(async()=>{
   try{
    await verifyCatalogActor(a,signal)
    let items:BundleCandidate[]=[],total=0
    if(catalog.kind==='BUILT_IN'){
     const page=await getPublishedTemplates(a,catalog.page,signal);total=page.total;items=page.items.map(i=>({kind:'BUILT_IN',id:i.templateId,title:i.title,versionId:i.versionId,versionNumber:i.versionNumber,templateKind:i.kind}))
    }else if(catalog.kind==='EXTERNAL'){
     const page=await getPsychCatalog(a,catalog.page,'',signal);total=page.total;items=page.items.flatMap(i=>i.availability==='AVAILABLE'?[{kind:'EXTERNAL',id:i.id,title:i.title,versionId:i.versionId,versionNumber:i.versionNumber,domain:new URL(i.url).hostname}]:[])
    }else if(catalog.kind==='PERSONAL_LINKS'){
     const page=await getExternalLinks(a,catalog.page,signal);total=page.total;items=page.items.flatMap(i=>'url'in i?[{kind:'PERSONAL_LINK',id:i.id,title:i.title,url:i.url,sourceNote:i.sourceNote}]:[])
    }else{
     const page=await getSavedTests(a,catalog.page,signal);total=page.total;items=page.items.flatMap((i):BundleCandidate[]=>i.availability!=='AVAILABLE'||!i.item?[]:i.kind==='BUILT_IN'?[{kind:'BUILT_IN',id:i.id,title:i.item.title,versionId:i.item.versionId,versionNumber:i.item.versionNumber,templateKind:i.item.kind}]:i.item.availability==='AVAILABLE'?[{kind:'EXTERNAL',id:i.id,title:i.item.title,versionId:i.item.versionId,versionNumber:i.item.versionNumber,domain:new URL(i.item.url).hostname}]:[])
    }
    await verifyCatalogActor(a,signal)
    if(valid())setCatalog(old=>({...old,items,total,status:'ready'}))
   }catch(e){if(valid()){if(auth(e)){retire(false);boundaryRef.current()}else setCatalog(old=>({...old,items:[],total:0,status:'error'}))}}
   finally{if(catalogRead.current===controller)catalogRead.current=null}
  })()
  return()=>controller.abort()
 },[actorId,verified,state,catalog.kind,catalog.page,epoch,retire])
 const inputs=rows.map(buildBundleRow)
 const canReview=verified&&state==='ready'&&!checking&&rows.length>=1&&inputs.every(i=>i!==null)
 function onAdd(candidate:BundleCandidate){if(state!=='ready'||checking||!verified||rows.length>=20||!catalog.items.some(c=>candidateKey(c)===candidateKey(candidate))||rows.some(r=>candidateKey(r.source)===candidateKey(candidate)))return;setRows(old=>[...old,createRow(candidate)]);setError(null)}
 function onRemove(id:string){if(state==='ready'&&!checking){setRows(old=>old.filter(r=>r.id!==id));setError(null)}}
 function onChange(id:string,field:BundleField,value:string){if(state==='ready'&&!checking){setRows(old=>old.map(r=>r.id===id?{...r,[field]:value}:r));setError(null)}}
 function start(){if(!verified||!verifiedRef.current||document.hidden||active.current)return null;const controller=new AbortController();active.current=controller;const token=++generation.current;setChecking(true);return {controller,signal:AbortSignal.any([controller.signal,AbortSignal.timeout(20000)]),valid:()=>live.current&&verifiedRef.current&&generation.current===token&&!controller.signal.aborted&&!document.hidden}}
 function end(controller:AbortController,valid:()=>boolean){if(active.current===controller){active.current=null;if(valid())setChecking(false)}}
 function access(e:unknown){if(!auth(e))return false;retire(false);boundaryRef.current();return true}
 async function onReview(){
  if(!canReview)return
  const op=start();if(!op)return
  try{const snapshot=await currentStage(op.signal);if(!op.valid())return
   const body=assignmentBundleInputSchema.safeParse({clientRequestId:crypto.randomUUID(),expectedStageRevision:snapshot.revision,items:inputs})
   if(!body.success){setError('invalid');return}
   reviewed.current=body.data;setStage(snapshot);setError(null);setState('review')
  }catch(e){if(op.valid()&&!access(e))setError(e instanceof ApiError&&e.status===409?'conflict':'load')}finally{end(op.controller,op.valid)}
 }
 async function commit(replay=false){
  const input=replay?pending.current:reviewed.current
  if(!input||replay&&(!checked||state!=='uncertain')||!replay&&(state!=='review'||!stage))return
  const op=start();if(!op)return
  let phase:'pre'|'write'|'post'='pre'
  try{
   if(replay)await own(op.signal)
   else{const actual=await currentStage(op.signal);if(actual.revision!==input.expectedStageRevision||actual.id!==stage?.id||actual.protocolVersionId!==stage.protocolVersionId)throw new ApiError(409,'STAGE_TRANSITION_CONFLICT')}
   if(!op.valid())return
   pending.current=input;setState('committing');setError(null);setChecked(false);phase='write'
   const result=await createAssignmentBundle(actorId,cardId,input,op.signal)
   phase='post';await own(op.signal);if(!op.valid())return
   pending.current=null;reviewed.current=null;setRows([]);setStage(null);setReceipt(result);setState('done');committedRef.current()
  }catch(e){
   if(!op.valid()||access(e))return
   if(replay||phase==='post'||phase==='write'&&(!(e instanceof ApiError)||e.status>=500||e.status===429)){pending.current=input;setRows([]);setStage(null);setState('uncertain');setChecked(false);setError('uncertain')}
   else{pending.current=null;reviewed.current=null;setStage(null);setState('ready');setError(e instanceof ApiError&&e.status===409?'conflict':e instanceof ApiError&&e.status===422?'invalid':'load')}
  }finally{end(op.controller,op.valid)}
 }
 async function onCheck(){
  if(state!=='uncertain'||!pending.current)return
  const op=start();if(!op)return
  setChecked(false)
  try{await own(op.signal);await getPsychAssignments(actorId,cardId,1,op.signal);await verifyCatalogActor(actor,op.signal);if(op.valid())setChecked(true)}catch(e){if(op.valid()&&!access(e))setError('uncertain')}finally{end(op.controller,op.valid)}
 }
 function close(){if(checking||state==='committing'||state==='uncertain'&&!checked)return;pending.current=null;reviewed.current=null;stop();onClose()}
 function change(kind:Kind,page=1){if(state==='ready'&&!checking){setCatalog(blankCatalog(kind,page));setEpoch(n=>n+1)}}
 return {state:verified?state:'retired' as const,rows:verified?rows:[],stage:verified?stage:null,receipt:verified?receipt:null,error:verified?error:null,checking:verified&&checking,checked:verified&&checked,canReview,availableZones,
 catalog:{...(verified?catalog:blankCatalog()),limit:20,onKindChange:(kind:Kind)=>change(kind),onPageChange:(page:number)=>change(catalog.kind,page),onRetry:()=>change(catalog.kind,catalog.page)},
 onAdd,onRemove,onChange,onReview:()=>void onReview(),onBack:()=>{if(state==='review'&&!checking){reviewed.current=null;setStage(null);setState('ready');setCatalog(blankCatalog(catalog.kind,catalog.page))}},onConfirm:()=>void commit(),onCheck:()=>void onCheck(),onRetry:()=>void commit(true),onClose:close}
}
export type AssignmentBundleVM=ReturnType<typeof useAssignmentBundle>
