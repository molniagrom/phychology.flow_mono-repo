import {useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react'
import {flushSync} from 'react-dom'
import {ApiError,ProtocolError} from '@/shared/api/http'
import {getClientSession} from '@/entities/client-session'
import {getSession} from '@/entities/session/model/session'
import {getClientCard} from '@/entities/client-card'
import {getClientIntake,getOwnerIntake,saveClientIntake,submitClientIntake,intakeSaveSchema,isIntakeComplete,sameIntake,type IntakeAnswers,type ClientIntake,type OwnerIntake,type IntakeScope} from '@/entities/intake'
type State='loading'|'retired'|'error'|'ready'
type Feedback='saving'|'saved'|'error'|'conflict'|'uncertain'|null
const boundary=(err:unknown)=>err instanceof ApiError&&(err.status===401||err.status===403||err.status===404||err.status===423||err.code==='SESSION_CHANGED')
export function useIntake(scope:IntakeScope,verified:boolean,accessBoundary:()=>void){
 const [state,setState]=useState<State>('loading'),[data,setData]=useState<ClientIntake|OwnerIntake|null>(null)
 const [answers,setAnswers]=useState<IntakeAnswers|null>(null),[position,setPosition]=useState(1),[busy,setBusy]=useState(false)
 const [feedback,setFeedback]=useState<Feedback>(null),[epoch,setEpoch]=useState(0)
 const active=useRef<AbortController|null>(null),generation=useRef(0),live=useRef(false),boundaryRef=useRef(accessBoundary)
 useLayoutEffect(()=>{boundaryRef.current=accessBoundary},[accessBoundary])
 const scopeId=scope.role==='CLIENT'?scope.membershipId:scope.cardId
 const role=scope.role,actorId=scope.actorId
 const retire=useCallback(()=>{
  generation.current++;live.current=false;active.current?.abort();active.current=null
  setData(null);setAnswers(null);setPosition(1);setBusy(false);setFeedback(null);setState('retired')
 },[])
 const verify=useCallback(async(signal:AbortSignal)=>{
  if(role==='CLIENT'){
   const session=await getClientSession(signal)
   if(session?.client.id!==actorId||!session.memberships.some(m=>m.id===scopeId))throw new ApiError(409,'SESSION_CHANGED')
  }else{
   const session=await getSession(signal)
   if(session?.id!==actorId)throw new ApiError(409,'SESSION_CHANGED')
   const card=await getClientCard(actorId,scopeId,signal)
   if(card.invitation.status!=='CONSUMED')throw new ProtocolError()
   const latest=await getSession(signal)
   if(latest?.id!==actorId)throw new ApiError(409,'SESSION_CHANGED')
  }
 },[actorId,role,scopeId])
 useEffect(()=>{
  if(!verified||document.visibilityState==='hidden')return
  const controller=new AbortController(),token=++generation.current;active.current=controller;live.current=true
  const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(15000)])
  const valid=()=>live.current&&token===generation.current&&!controller.signal.aborted
  void (async()=>{
   try{
    await verify(signal)
    const value=role==='CLIENT'?await getClientIntake(actorId,scopeId,signal):await getOwnerIntake(actorId,scopeId,signal)
    await verify(signal)
    if(!valid())return
    setData(value);setAnswers(value.answers);setPosition('position' in value&&typeof value.position==='number'?value.position:1);setState('ready');setBusy(false);setFeedback(null)
   }catch(err){if(valid()){if(boundary(err)){retire();boundaryRef.current()}else{setState('error');setData(null);setAnswers(null);setBusy(false)}}}
   finally{if(active.current===controller)active.current=null}
  })()
  const hide=()=>flushSync(retire)
  const focus=()=>{hide();boundaryRef.current()}
  const visibility=()=>{if(document.visibilityState==='hidden')hide();else focus()}
  const show=(e:PageTransitionEvent)=>{if(e.persisted)focus()}
  window.addEventListener('focus',focus);window.addEventListener('pagehide',hide);window.addEventListener('pageshow',show);document.addEventListener('visibilitychange',visibility)
  // Retire the current generation, including any write started after this effect.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return()=>{live.current=false;generation.current++;controller.abort();active.current?.abort();active.current=null;window.removeEventListener('focus',focus);window.removeEventListener('pagehide',hide);window.removeEventListener('pageshow',show);document.removeEventListener('visibilitychange',visibility)}
 },[actorId,role,scopeId,verified,epoch,retire,verify])
 const client=role==='CLIENT'&&data&&'revision' in data?data:null
 const dirty=!!client&&!!answers&&(position!==client.position||!sameIntake(answers,client.answers))
 const editable=verified&&state==='ready'&&!!client&&client.status!=='SUBMITTED'&&!busy&&feedback!=='conflict'&&feedback!=='uncertain'
 const run=useCallback(async(operation:'save'|'submit',snapshot:ClientIntake,values:IntakeAnswers,at:number)=>{
  if(!verified||role!=='CLIENT'||!live.current||active.current||document.visibilityState==='hidden')return
  const input=intakeSaveSchema.safeParse({schemaVersion:1,expectedRevision:snapshot.revision,position:at,answers:values})
  if(!input.success){setFeedback('error');return}
  const controller=new AbortController(),token=++generation.current;active.current=controller;setBusy(true);setFeedback('saving')
  const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(15000)])
  const valid=()=>live.current&&token===generation.current&&!controller.signal.aborted
  let phase:'pre'|'write'|'post'='pre'
  try{
   await verify(signal)
   if(!valid())return
   phase='write'
   const result=operation==='save'?await saveClientIntake(actorId,scopeId,input.data,signal):await submitClientIntake(actorId,scopeId,snapshot.revision,signal)
   phase='post'
   await verify(signal)
   if(valid()){setData(result);setAnswers(result.answers);setPosition(result.position);setFeedback('saved')}
  }catch(err){
   if(!valid())return
   if(boundary(err)){retire();boundaryRef.current();return}
   try{await verify(AbortSignal.any([controller.signal,AbortSignal.timeout(10000)]))}catch{if(valid()){retire();boundaryRef.current()}return}
   if(valid())setFeedback(phase==='write'&&err instanceof ApiError&&err.code==='INTAKE_CONFLICT'?'conflict':(phase==='post'||phase==='write'&&(!(err instanceof ApiError)||err.status>=500||err.status===429))?'uncertain':'error')
  }finally{if(active.current===controller){active.current=null;if(valid())setBusy(false)}}
 },[actorId,role,scopeId,verified,verify,retire])
 const save=useCallback(()=>{if(editable&&client&&answers&&dirty)void run('save',client,answers,position)},[editable,client,answers,dirty,run,position])
 useEffect(()=>{
  if(!editable||!dirty||feedback!==null)return
  const timeout=window.setTimeout(save,900)
  return()=>window.clearTimeout(timeout)
 },[editable,dirty,feedback,save])
 function reload(){retire();setState('loading');setEpoch(n=>n+1)}
 function submit(){if(editable&&client&&answers&&!dirty&&client.status==='DRAFT'&&isIntakeComplete(answers))void run('submit',client,answers,position)}
 return {state:verified?state:'retired' as const,data:verified?data:null,answers:verified?answers:null,position:verified?position:1,busy:verified&&busy,dirty:verified&&dirty,feedback:verified?feedback:null,
  onAnswer:(value:IntakeAnswers)=>{if(editable){setAnswers(value);setFeedback(null)}},
  onPosition:(value:number)=>{if(editable&&Number.isInteger(value)&&value>=1&&value<=8){setPosition(value);setFeedback(null)}},
  onSave:save,onSubmit:submit,onReload:reload}
}
