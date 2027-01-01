import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {useQuery,useQueryClient} from '@tanstack/react-query'
import {ApiError} from '@/shared/api/http'
import {SESSION_KEY,PSYCHOLOGIST_LOGOUT_KEY,type SessionUser} from '@/entities/session'
import {assignmentCreateInputSchema,assignmentsKey,assignmentsOptions,createAssignment,availableVisibility,type ResultVisibility,type AssignmentCreateInput} from '@/entities/assignment'
import {getPsychCatalog,getCatalogVersion,getSavedTests} from '@/entities/external-test-catalog'
import {getPublishedTemplates,getExternalLinks} from '@/entities/test-template'
import type {ContinuationKind} from './continuation'

const isBoundary=(e:unknown)=>e instanceof ApiError&&(e.status===401||e.status===403||e.code==='SESSION_CHANGED')
export type Outcome='uncertain'|'invalid'|'missing'|'conflict'|'failed'
function issue(error:unknown):Outcome{
 if(!(error instanceof ApiError)||error.status>=500)return 'uncertain'
 if(error.code==='ASSIGNMENT_CONFLICT'||error.code==='EXTERNAL_URL_BLOCKED'||error.code==='CATALOG_CONFLICT')return 'conflict'
 if(error.status===404)return 'missing'
 if(error.status===422||error.status===400)return 'invalid'
 return 'failed'
}

export function usePsychAssignments({actorId,cardId,verified,accessBoundary}:{actorId:string;cardId:string;verified:boolean;accessBoundary:()=>void}){
 const client=useQueryClient()
 const [page,setPage]=useState(1),[editor,setEditor]=useState(false),[busy,setBusy]=useState(false)
 const [documentReady,setDocumentReady]=useState(true)
 const [submittedSelection,setSubmittedSelection]=useState<string|null>(null)
 const [continuationId,setContinuationId]=useState<string|null>(null)
 const [continued,setContinued]=useState<ContinuationKind|null>(null)
 const [previousVerified,setPreviousVerified]=useState(verified)
 const [notice,setNotice]=useState(false),[outcome,setOutcome]=useState<Outcome|null>(null),[attempt,setAttempt]=useState<AssignmentCreateInput|null>(null),[checked,setChecked]=useState(false)
 const [kind,setKind]=useState<''|'BUILT_IN'|'EXTERNAL'>(''),[sourcePage,setSourcePage]=useState(1),[versionId,setVersionId]=useState(''),[visibility,setVisibility]=useState<''|ResultVisibility>('')
 const [externalMode,setExternalMode]=useState<'DIRECT'|'CATALOG'|'SAVED'>('DIRECT'),[builtMode,setBuiltMode]=useState<'ALL'|'SAVED'>('ALL'),[catalogVersionId,setCatalogVersionId]=useState('')
 const [methodVersionId,setMethodVersionId]=useState(''),[methodEditing,setMethodEditing]=useState(false)
 const [title,setTitle]=useState(''),[url,setUrl]=useState(''),[sourceNote,setSourceNote]=useState('')
 const [firstDate,setFirstDate]=useState(''),[zone,setZone]=useState(''),[early,setEarly]=useState('0')
 const [total,setTotal]=useState('1'),[mode,setMode]=useState<''|'calendar'|'afterCompletion'>(''),[interval,setInterval]=useState(''),[missedPolicy,setMissedPolicy]=useState<''|'continue'|'pause'>('')
 const [requestId,setRequestId]=useState(()=>crypto.randomUUID())
 const mounted=useRef(false),live=useRef(false),lock=useRef(false),handled=useRef(false),generation=useRef(0),write=useRef<AbortController|null>(null),documentEpoch=useRef(0)
 const query=useQuery({...assignmentsOptions(actorId,cardId,page),enabled:verified&&documentReady})
 const sources=useQuery({
  queryKey:[...assignmentsKey(actorId,cardId),'source',kind,externalMode,builtMode,sourcePage],
  queryFn:async({signal})=>{
   const actor={role:'PSYCHOLOGIST' as const,id:actorId}
   if(kind==='BUILT_IN'&&builtMode==='SAVED'){const result=await getSavedTests(actor,sourcePage,signal);return {kind:'BUILT_IN' as const,...result,items:result.items.flatMap(row=>row.kind==='BUILT_IN'&&row.availability==='AVAILABLE'&&row.item?[row.item]:[])}}
   if(kind==='EXTERNAL'&&externalMode==='SAVED'){const result=await getSavedTests(actor,sourcePage,signal);return {kind:'CATALOG' as const,...result,items:result.items.flatMap(row=>row.kind==='EXTERNAL'&&row.item?[row.item]:[])}}
   return kind==='BUILT_IN'?{kind:'BUILT_IN' as const,...await getPublishedTemplates(actor,sourcePage,signal)}:externalMode==='CATALOG'?{kind:'CATALOG' as const,...await getPsychCatalog(actor,sourcePage,'',signal)}:{kind:'EXTERNAL' as const,...await getExternalLinks(actor,sourcePage,signal)}
  },
  enabled:verified&&documentReady&&editor&&!!kind,gcTime:0,staleTime:0,retry:false,refetchOnWindowFocus:false,networkMode:'always',
 })
 if(previousVerified!==verified){setPreviousVerified(verified);if(!verified){setSubmittedSelection(null);setChecked(false);if(busy){setBusy(false);setOutcome('uncertain')}}}
 const boundary=isBoundary(query.error)||isBoundary(sources.error)
 const ready=verified&&documentReady&&!boundary&&query.isSuccess&&!query.isFetching
 const catalog=verified&&documentReady&&!boundary&&sources.isSuccess&&!sources.isFetching?sources.data:undefined
 const selectedCatalog=catalog?.kind==='CATALOG'?catalog.items.find(item=>item.versionId===catalogVersionId&&item.availability==='AVAILABLE'):undefined
 const selectedVersion=catalog?.kind==='BUILT_IN'?catalog.items.find(item=>item.versionId===versionId):undefined
 const data=ready?query.data:undefined
 if(continuationId&&!data)setContinuationId(null)
 if(submittedSelection&&data&&!data.items.some(item=>item.id===submittedSelection&&(item.source.kind==='BUILT_IN'||!!item.source.methodVersionId)))setSubmittedSelection(null)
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
   documentEpoch.current++;live.current=false;setDocumentReady(false);setSubmittedSelection(null);generation.current++;setChecked(false)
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
 useEffect(()=>{
  if(boundary&&!handled.current){handled.current=true;accessBoundary()}
  if(!boundary)handled.current=false
 },[boundary,accessBoundary])
 function canAct(){return mounted.current&&live.current&&client.getQueryState(SESSION_KEY)?.fetchStatus==='idle'&&client.getQueryData<SessionUser|null>(SESSION_KEY)?.id===actorId&&client.isMutating({mutationKey:PSYCHOLOGIST_LOGOUT_KEY,exact:true})===0}
 function reset(){
  setKind('');setBuiltMode('ALL');setExternalMode('DIRECT');setCatalogVersionId('');setSourcePage(1);setVersionId('');setVisibility('');setTitle('');setUrl('');setSourceNote('');setMethodVersionId('');setMethodEditing(false);setFirstDate('');setZone('');setEarly('0');setTotal('1');setMode('');setInterval('');setMissedPolicy('');setRequestId(crypto.randomUUID());setAttempt(null);setOutcome(null);setChecked(false)
 }
 function openEditor(){if(continuationId)return;setSubmittedSelection(null);reset();setNotice(false);setContinued(null);setEditor(true)}
 function lockContinuation(id:string,locked:boolean){
  setContinuationId(locked?id:null)
  if(locked){setNotice(false);setContinued(null)}
 }
 function finishContinuation(action:ContinuationKind|'RELOAD'){
  setContinuationId(null)
  setContinued(action==='RELOAD'?null:action)
  if(action==='NEW')setPage(1)
  void client.invalidateQueries({queryKey:assignmentsKey(actorId,cardId)})
 }
 function cancelEditor(){reset();setEditor(false)}
 const uncertain=outcome==='uncertain'
 const fieldsDisabled=busy||uncertain||!ready
 async function submit(){
  if(lock.current||!canAct()||methodEditing&&!uncertain||uncertain&&(!checked||!attempt))return
  if(!uncertain&&kind==='EXTERNAL'&&externalMode!=='DIRECT'&&!selectedCatalog){setOutcome('invalid');return}
  if(!uncertain&&kind==='BUILT_IN'&&!availableVisibility(selectedVersion?.kind,visibility)){setOutcome('invalid');return}
  const scheduleBase={firstDate,timeZone:zone,earlyOpeningDays:early===''?-1:Number(early),total:kind==='EXTERNAL'?1:(total===''?0:Number(total))}
  const schedule=scheduleBase.total===1?{...scheduleBase,mode:'single'}:mode==='calendar'?{...scheduleBase,mode,intervalDays:interval===''?0:Number(interval),missedPolicy}:{...scheduleBase,mode,intervalDays:interval===''?0:Number(interval)}
  const candidate=uncertain&&attempt?attempt:{clientRequestId:requestId,schedule,source:kind==='BUILT_IN'?{kind,versionId,resultVisibility:visibility}:kind==='EXTERNAL'?(externalMode!=='DIRECT'?{kind,catalogVersionId,...(methodVersionId?{methodVersionId}:{})}:{kind,title,url,sourceNote,...(methodVersionId?{methodVersionId}:{})}):null}
  const parsed=assignmentCreateInputSchema.safeParse(candidate)
  if(!parsed.success){setOutcome('invalid');return}
  const input=parsed.data
  setAttempt(input);lock.current=true;setBusy(true);setChecked(false);setNotice(false);setOutcome(null)
  const controller=new AbortController(),token=++generation.current;write.current=controller
  const current=()=>mounted.current&&!controller.signal.aborted&&generation.current===token
  let phase:'pre'|'write'='pre'
  try{
   if(!uncertain){
    const actor={role:'PSYCHOLOGIST' as const,id:actorId}
    if(input.source.kind==='EXTERNAL'&&'catalogVersionId' in input.source){
     const latest=await getCatalogVersion(actor,input.source.catalogVersionId,controller.signal)
     if(latest.availability!=='AVAILABLE')throw new ApiError(409,'CATALOG_CONFLICT')
    }
    if(kind==='BUILT_IN'&&builtMode==='SAVED'||kind==='EXTERNAL'&&externalMode==='SAVED'){
     const latest=await getSavedTests(actor,sourcePage,controller.signal),source=input.source
     const found=latest.items.some(row=>row.availability==='AVAILABLE'&&row.item&&(row.kind==='BUILT_IN'&&source.kind==='BUILT_IN'&&row.item.versionId===source.versionId||row.kind==='EXTERNAL'&&source.kind==='EXTERNAL'&&'catalogVersionId' in source&&row.item.versionId===source.catalogVersionId))
     if(!found)throw new ApiError(409,'CATALOG_CONFLICT')
    }
    if(!current())return
    if(!canAct())throw new ApiError(409,'SESSION_CHANGED')
   }
   phase='write';await createAssignment(actorId,cardId,input,controller.signal)
   if(!current())return
   if(!canAct()){setOutcome('uncertain');return}
   reset();setEditor(false);setNotice(true);setPage(1);void client.invalidateQueries({queryKey:assignmentsKey(actorId,cardId)});return true
  }catch(error){
   if(!current())return
   if(isBoundary(error)){accessBoundary();return}
   const result=phase==='pre'&&!(error instanceof ApiError&&(error.status===409||error.status===404))?'failed':issue(error)
   if(uncertain&&attempt){setOutcome('uncertain');setNotice(false);setChecked(false);return}
   setOutcome(result)
   // Reuse the key exclusively for ambiguous same-payload replay. Known validation/missing/conflict allow a new deliberate request.
   if(result!=='uncertain'){setAttempt(null);setRequestId(crypto.randomUUID())}
   if(result==='conflict'||result==='missing'){if(input.source.kind==='EXTERNAL'&&'catalogVersionId' in input.source)setCatalogVersionId('');if(input.source.kind==='BUILT_IN'&&builtMode==='SAVED')changeVersion('');void client.invalidateQueries({queryKey:assignmentsKey(actorId,cardId)})}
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
 function changeBuiltMode(value:string){setBuiltMode(value==='SAVED'?'SAVED':'ALL');changeVersion('');setSourcePage(1)}
 function changeCatalogVersion(id:string){setCatalogVersionId(id);setMethodVersionId('')}
 function changeExternalMode(value:string){setMethodVersionId('');setExternalMode(value==='CATALOG'?'CATALOG':value==='SAVED'?'SAVED':'DIRECT');setCatalogVersionId('');setTitle('');setUrl('');setSourceNote('');setSourcePage(1)}
 function changeKind(value:string){setBuiltMode('ALL');setExternalMode('DIRECT');setCatalogVersionId('');setKind(value==='BUILT_IN'||value==='EXTERNAL'?value:'');if(value!=='BUILT_IN'){setTotal('1');setMode('');setInterval('');setMissedPolicy('')}setVersionId('');setVisibility('');setMethodVersionId('');setMethodEditing(false);setSourcePage(1)}
 function changeTotal(value:string){setTotal(value);if(Number(value)<=1){setMode('');setInterval('');setMissedPolicy('')}}
 function changeMode(value:string){setMode(value==='calendar'||value==='afterCompletion'?value:'');if(value!=='calendar')setMissedPolicy('')}
 function changeMissedPolicy(value:string){setMissedPolicy(value==='continue'||value==='pause'?value:'')}
 function changeVersion(value:string){setVersionId(value);setVisibility('')}
 function changeVisibility(value:string){setVisibility(availableVisibility(selectedVersion?.kind,value)?value:'')}
 function fillSavedLink(id:string){if(catalog?.kind==='EXTERNAL'){const item=catalog.items.find(x=>x.id===id);if(item&&'url' in item){setTitle(item.title);setUrl(item.url);setSourceNote(item.sourceNote)}}}
 function openSubmitted(id:string){if(canAct()&&data?.items.some(item=>item.id===id&&(item.schedule.mode!=='single'||item.schedule.availability!=='FINISHED')&&(item.source.kind==='BUILT_IN'||!!item.source.methodVersionId))&&!busy&&!editor)setSubmittedSelection(id)}
 function closeSubmitted(){setSubmittedSelection(null)}
 function changeSourcePage(value:number){setSourcePage(value);changeVersion('');if(externalMode!=='DIRECT')changeCatalogVersion('');else setCatalogVersionId('')}
 return {
  continuationId,lockContinuation,finishContinuation,continued,
  visible:verified&&documentReady&&!boundary,ready,data,catalog,page,setPage,sourcePage,
  editor,busy,notice,outcome,uncertain,hasAttempt:!!attempt,checked,fieldsDisabled,
  kind,selectedVersion,builtMode,changeBuiltMode,externalMode,changeExternalMode,catalogVersionId,setCatalogVersionId:changeCatalogVersion,selectedCatalog,visibility,title,url,sourceNote,methodVersionId,setMethodVersionId,methodEditing,setMethodEditing,firstDate,zone,early,total,mode,interval,missedPolicy,availableZones,
  openEditor,cancelEditor,submit,check,submittedSelection,openSubmitted,closeSubmitted,changeKind,changeVisibility,fillSavedLink,changeSourcePage,
  changeVersion,setTitle,setUrl,setSourceNote,setFirstDate,setZone,setEarly,changeTotal,changeMode,changeMissedPolicy,setInterval,
  listLoading:query.isFetching,listFailed:query.isError&&!query.isFetching,reloadList:query.refetch,
  sourceLoading:sources.isFetching,sourceFailed:sources.isError,reloadSources:sources.refetch,
 }
}
