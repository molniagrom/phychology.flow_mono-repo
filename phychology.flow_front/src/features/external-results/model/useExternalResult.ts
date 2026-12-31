import {useLayoutEffect,useRef,useState} from 'react'
import {flushSync} from 'react-dom'
import {ApiError} from '@/shared/api/http'
import {getSession} from '@/entities/session'
import {getClientSession} from '@/entities/client-session'
import {getExternalResult,saveExternalResult,externalCreateSchema,externalCorrectionSchema,type ExternalResultScope,type ExternalResult,type ExternalCreate,type ExternalCorrection} from '@/entities/external-method'
import {canonicalManualDecimal,type ScoreEntry} from '../../manual-results/model/manualDraft'
type Pending=ExternalCreate|ExternalCorrection
type State='loading'|'ready'|'edit'|'review'|'saving'|'uncertain'|'error'|'not-open'|'retired'
export function useExternalResult(scope:ExternalResultScope,accessBoundary:()=>void){
 const [state,setState]=useState<State>('loading'),[data,setData]=useState<ExternalResult|null>(null),[epoch,setEpoch]=useState(0)
 const [date,setDate]=useState(''),[entries,setEntries]=useState<Record<string,ScoreEntry>>({}),[pending,setPending]=useState<Pending|null>(null)
 const [checked,setChecked]=useState(false),[checkBusy,setCheckBusy]=useState(false),[conflict,setConflict]=useState(false),[requestId,setRequestId]=useState(()=>crypto.randomUUID())
 const active=useRef<AbortController|null>(null),retired=useRef(false),boundary=useRef(accessBoundary)
 useLayoutEffect(()=>{boundary.current=accessBoundary},[accessBoundary])
 const {role,actorId,assignmentId,methodVersionId}=scope,entityId=role==='CLIENT'?scope.membershipId:scope.cardId
 const exact:ExternalResultScope=role==='CLIENT'?{role,actorId,membershipId:entityId,assignmentId,methodVersionId}:{role,actorId,cardId:entityId,assignmentId,methodVersionId}
 async function verify(signal:AbortSignal){
  if(role==='CLIENT'){const session=await getClientSession(signal);signal.throwIfAborted();if(session?.client.id!==actorId||!session.memberships.some(m=>m.id===entityId))throw new ApiError(401,'SESSION_CHANGED')}
  else{const session=await getSession(signal);signal.throwIfAborted();if(!session||session.id!==actorId)throw new ApiError(401,'SESSION_CHANGED')}
 }
 function authError(e:unknown){if(e instanceof ApiError&&(e.status===401||e.status===403||e.code==='SESSION_CHANGED')){retired.current=true;setState('retired');setData(null);setEntries({});setPending(null);boundary.current();return true}return false}
 useLayoutEffect(()=>{
  function retire(notify:boolean){retired.current=true;active.current?.abort();flushSync(()=>{setState('retired');setData(null);setEntries({});setPending(null);setDate('');setChecked(false)});if(notify)boundary.current()}
  const focus=()=>retire(true),hide=()=>retire(false),visible=()=>{if(document.hidden)hide();else focus()},show=(e:PageTransitionEvent)=>{if(e.persisted)focus()}
  window.addEventListener('focus',focus);window.addEventListener('pagehide',hide);window.addEventListener('pageshow',show);document.addEventListener('visibilitychange',visible)
  return()=>{active.current?.abort();window.removeEventListener('focus',focus);window.removeEventListener('pagehide',hide);window.removeEventListener('pageshow',show);document.removeEventListener('visibilitychange',visible)}
 },[])
 useLayoutEffect(()=>{
  if(retired.current||document.hidden)return
  const controller=new AbortController();active.current=controller
  void (async()=>{try{const result=await getExternalResult(exact,controller.signal);await verify(controller.signal);if(!controller.signal.aborted&&!retired.current){setData(result);setState(result.record?'ready':'edit');setDate('');setEntries({})}}
   catch(e){if(controller.signal.aborted||retired.current||authError(e))return;setState(e instanceof ApiError&&(e.code==='ASSIGNMENT_NOT_OPEN'||e.code==='ASSIGNMENT_FINISHED')?'not-open':'error')}
   finally{if(active.current===controller)active.current=null}})()
  return()=>controller.abort()
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[role,actorId,entityId,assignmentId,methodVersionId,epoch])
 const values=data?.method.fields.map(f=>{
  const entry=entries[f.id]
  if(!entry)return null
  if(entry.missing)return {fieldId:f.id,value:null}
  const value=canonicalManualDecimal(entry.raw)
  return value!==null&&Number(value)>=Number(f.min)&&Number(value)<=Number(f.max)?{fieldId:f.id,value}:null
 })
 let input:Pending|null=null
 if(data&&values&&values.every(v=>v!==null)){
  const parsed=data.record?externalCorrectionSchema.safeParse({expectedRevision:data.record.revision,clientRequestId:requestId,values}):externalCreateSchema.safeParse({clientRequestId:requestId,date,values})
  if(parsed.success)input=parsed.data
 }
 function edit(){if(!data?.record||!data.canEdit||state!=='ready')return;setDate(data.record.date);setEntries(Object.fromEntries(data.record.values.map(v=>[v.fieldId,{raw:v.value??'',missing:v.value===null}])));setRequestId(crypto.randomUUID());setConflict(false);setState('edit')}
 function review(){if(state==='edit'&&input){setPending(input);setState('review')}}
 function cancel(){if(state==='review'){setPending(null);setState('edit')}else if(state==='edit'&&data?.record){setEntries({});setState('ready')}}
 function reload(){if(retired.current||document.hidden||active.current)return;setData(null);setPending(null);setEntries({});setRequestId(crypto.randomUUID());setState('loading');setEpoch(n=>n+1)}
 async function save(){
  if(retired.current||document.hidden||active.current||!pending||state!=='review'&&state!=='uncertain'||state==='uncertain'&&!checked)return
  const controller=new AbortController();active.current=controller;setState('saving');setChecked(false);setConflict(false)
  try{
   await verify(controller.signal);await saveExternalResult(exact,pending,controller.signal);await verify(controller.signal)
   const result=await getExternalResult(exact,controller.signal);await verify(controller.signal)
   if(controller.signal.aborted||retired.current||document.hidden)return
   setData(result);setPending(null);setEntries({});setDate('');setState('ready')
  }catch(e){
   if(controller.signal.aborted||retired.current||authError(e))return
   if(e instanceof ApiError&&e.code==='ASSIGNMENT_FINISHED'){setData(null);setEntries({});setPending(null);setDate('');setChecked(false);setState('not-open');return}
   if(state==='uncertain'||!(e instanceof ApiError)||e.status>=500||e.status===429){setState('uncertain');return}
   if(e.status===409){setConflict(true);setState('uncertain');return}
   setState('error')
  }finally{if(active.current===controller)active.current=null}
 }
 async function check(){
  if(state!=='uncertain'||active.current||retired.current||document.hidden)return
  const controller=new AbortController();active.current=controller;setCheckBusy(true);setChecked(false)
  try{const latest=await getExternalResult(exact,controller.signal);await verify(controller.signal);if(!controller.signal.aborted&&!retired.current){setData(latest);setChecked(true)}}
  catch(e){if(!controller.signal.aborted&&!retired.current){if(e instanceof ApiError&&e.code==='ASSIGNMENT_FINISHED'){setData(null);setEntries({});setPending(null);setDate('');setChecked(false);setState('not-open')}else authError(e)}}
  finally{if(active.current===controller){active.current=null;if(!controller.signal.aborted&&!retired.current)setCheckBusy(false)}}
 }
 function editScore(id:string,entry:ScoreEntry){if(state==='edit')setEntries(old=>({...old,[id]:entry}))}
 return {state,data,date,setDate,entries,editScore,input,pending,checked,checkBusy,conflict,edit,review,cancel,reload,save,check}
}