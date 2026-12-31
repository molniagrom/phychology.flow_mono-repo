import {useCallback,useEffect,useRef,useState} from 'react'
import {flushSync} from 'react-dom'
import {useQueryClient} from '@tanstack/react-query'
import {getSession,SESSION_KEY} from '@/entities/session'
import {getLockState,lockSession,reportActivity,unlockSession,type LockState,type UnlockedState} from '@/entities/psychologist-lock'
import {logoutPsychologist} from '@/features/auth'
import {ApiError} from '@/shared/api/http'
import {PSYCHOLOGIST_LOCK_NOTICE} from '@/shared/api/psychologistLockNotice'
import {checkDelay,shouldReportActivity,deadlineFromServer} from './lockTiming'
import {retirePsychologistCache} from './lockCache'

type Failure='credentials'|'challenge'|'rate'|'network'|null
type Gate={kind:'checking'|'error'|'locked'|'uncertain'|'unlocking'|'signingOut'|'login';error:Failure;canUnlock:boolean}
 |{kind:'ready';actorId:string;status:UnlockedState;deadlineAt:number|null}
const neutral=(kind:Exclude<Gate['kind'],'ready'>,error:Failure=null,canUnlock=false):Gate=>({kind,error,canUnlock})
const isLocked=(error:unknown)=>error instanceof ApiError&&error.status===423&&error.code==='SESSION_LOCKED'
const isExpired=(error:unknown)=>error instanceof ApiError&&(error.status===401||error.status===403)
const channelName='phychology-psychologist-lock'
/** Uncertain manual action survives ordinary route remount within this document. */
let unresolvedManualLock=false
let unresolvedLogout=false

export function usePsychologistLock(){
 const client=useQueryClient()
 const [gate,setGate]=useState<Gate>(()=>neutral('checking'))
 const [concealing,setConcealing]=useState(false)
 const live=useRef<Gate>(gate),challenge=useRef<string|null>(null),epoch=useRef(0)
 const active=useRef<AbortController|null>(null),activity=useRef<AbortController|null>(null)
 const lastActivity=useRef(-Infinity),channel=useRef<BroadcastChannel|null>(null)
 const disposed=useRef(false),timer=useRef<number|undefined>(undefined),deadlineTimer=useRef<number|undefined>(undefined)
 const publish=useCallback((next:Gate)=>{
  live.current=next
  setGate(next);setConcealing(false)
 },[])
 const stop=useCallback(()=>{
  epoch.current++;active.current?.abort();active.current=null;activity.current?.abort();activity.current=null;lastActivity.current=-Infinity
  window.clearTimeout(timer.current);timer.current=undefined;window.clearTimeout(deadlineTimer.current);deadlineTimer.current=undefined;challenge.current=null
 },[])
 const close=useCallback((kind:Exclude<Gate['kind'],'ready'>='checking',error:Failure=null)=>{
  stop();publish(neutral(kind,error));retirePsychologistCache(client)
 },[client,publish,stop])
 const current=useCallback((controller:AbortController,generation:number)=>!disposed.current&&!controller.signal.aborted&&generation===epoch.current,[ ])
 const recheckLater=useCallback((delay=0)=>{const generation=epoch.current;window.setTimeout(()=>{if(!disposed.current&&epoch.current===generation)window.dispatchEvent(new Event(PSYCHOLOGIST_LOCK_NOTICE))},delay)},[])
 const resolveLocked=useCallback((status:Extract<LockState,{state:'LOCKED'}>)=>{
  flushSync(()=>close('locked'));unresolvedManualLock=false
  challenge.current=status.lockChallenge
  publish(neutral('locked',null,true))
 },[close,publish])
 const broadcast=useCallback((kind:'pending'|'logout-pending'|'recheck'='recheck')=>{channel.current?.postMessage(kind)},[])
 const check=useCallback(async(hard=false)=>{
  if(disposed.current||document.hidden)return
  const previous=live.current
  if(hard)close('checking')
  else if(active.current||activity.current)return
  const controller=new AbortController();active.current=controller
  const generation=epoch.current
  try{
   let started=performance.now()
   let status=await getLockState(controller.signal,previous.kind==='ready'?previous.actorId:undefined)
   if(!current(controller,generation))return
   if(unresolvedLogout){close('uncertain','network');return}
   if(status.state==='LOCKED'){resolveLocked(status);return}
   if(unresolvedManualLock){close('uncertain','network');return}
   const actor=await getSession(AbortSignal.any([controller.signal,AbortSignal.timeout(10_000)]))
   if(!current(controller,generation))return
   if(!actor){close('login');return}
   if(previous.kind==='ready'&&previous.actorId!==actor.id){close('checking');recheckLater();return}
   // Cold bootstrap status is neutral, never bind its mode/deadline to a later actor.
   if(previous.kind!=='ready'){
    started=performance.now();status=await getLockState(controller.signal,actor.id)
    if(!current(controller,generation))return
    if(status.state==='LOCKED'){resolveLocked(status);return}
    const verified=await getSession(AbortSignal.any([controller.signal,AbortSignal.timeout(10_000)]))
    if(!current(controller,generation))return
    if(verified?.id!==actor.id){close('error','network');return}
   }
   const deadlineAt=deadlineFromServer(status,started)
   if(deadlineAt!==null&&deadlineAt<=performance.now()){close('checking');recheckLater(250);return}
   client.setQueryData(SESSION_KEY,actor)
   publish({kind:'ready',actorId:actor.id,status,deadlineAt})
  }catch(error){
   if(!current(controller,generation))return
   if(isExpired(error)){unresolvedManualLock=false;unresolvedLogout=false;close('login')}
   else if(error instanceof ApiError&&error.code==='SESSION_CHANGED'){close('checking');recheckLater()}
   else if(isLocked(error)){close('checking');recheckLater()}
   else close(unresolvedManualLock||unresolvedLogout?'uncertain':'error','network')
  }finally{if(active.current===controller)active.current=null}
 },[client,close,current,publish,resolveLocked,recheckLater])
 const lock=useCallback(async()=>{
  const previous=live.current
  if(previous.kind!=='ready'||document.hidden)return
  unresolvedManualLock=true
  flushSync(()=>close('checking'));broadcast('pending')
  const controller=new AbortController();active.current=controller;const generation=epoch.current
  try{
   const status=await lockSession(previous.actorId,controller.signal)
   if(!current(controller,generation))return
   if(status.state!=='LOCKED'){close('uncertain','network');return}
   resolveLocked(status);broadcast()
  }catch(error){
   if(!current(controller,generation))return
   if(isExpired(error)){unresolvedManualLock=false;close('login')}
   else{close('uncertain','network');broadcast()}
  }finally{if(active.current===controller)active.current=null}
 },[close,current,resolveLocked,broadcast])
 const unlock=useCallback(async(password:string)=>{
  const previous=live.current,proof=challenge.current
  if(previous.kind!=='locked'||!proof||active.current||document.hidden)return
  challenge.current=null;unresolvedManualLock=true;publish(neutral('unlocking'))
  const controller=new AbortController();active.current=controller;const generation=epoch.current
  try{
   const status=await unlockSession(proof,password,controller.signal)
   if(!current(controller,generation))return
   if(status.state!=='UNLOCKED'){close('error','challenge');return}
   // Do not reveal by the unlock response alone.
   const actor=await getSession(AbortSignal.any([controller.signal,AbortSignal.timeout(10_000)]))
   if(!current(controller,generation))return
   if(!actor){close('login');return}
   const started=performance.now(),bound=await getLockState(controller.signal,actor.id)
   if(!current(controller,generation))return
   if(bound.state==='LOCKED'){resolveLocked(bound);return}
   const verified=await getSession(AbortSignal.any([controller.signal,AbortSignal.timeout(10_000)]))
   if(!current(controller,generation))return
   if(verified?.id!==actor.id){close('uncertain','network');return}
   unresolvedManualLock=false;unresolvedLogout=false
   const deadlineAt=deadlineFromServer(bound,started)
   if(deadlineAt!==null&&deadlineAt<=performance.now()){close('checking');recheckLater(250);return}
   retirePsychologistCache(client);client.setQueryData(SESSION_KEY,verified)
   publish({kind:'ready',actorId:verified.id,status:bound,deadlineAt});broadcast()
  }catch(error){
   if(!current(controller,generation))return
   const reason:Failure=error instanceof ApiError&&error.code==='LOCK_CHALLENGE_INVALID'?'challenge':error instanceof ApiError&&error.code==='INVALID_CREDENTIALS'?'credentials':error instanceof ApiError&&error.status===429?'rate':'network'
   if(reason==='credentials'||reason==='rate'){
    unresolvedManualLock=false
    try{
     const status=await getLockState(controller.signal)
     if(!current(controller,generation))return
     if(status.state==='LOCKED'){resolveLocked(status);publish(neutral('locked',reason,true))}else close('error','challenge')
    }catch{if(current(controller,generation))close('error','network')}
   }else close(reason==='network'?'uncertain':'error',reason)
  }finally{if(active.current===controller)active.current=null}
 },[client,close,current,publish,broadcast,resolveLocked,recheckLater])
 const signOut=useCallback(async()=>{
  if(live.current.kind==='signingOut')return
  unresolvedLogout=true
  flushSync(()=>close('signingOut'));broadcast('logout-pending')
  const controller=new AbortController();active.current=controller;const generation=epoch.current
  try{
   await logoutPsychologist(AbortSignal.any([controller.signal,AbortSignal.timeout(10_000)]))
   if(!current(controller,generation))return
   unresolvedManualLock=false;unresolvedLogout=false;close('login');broadcast()
  }catch{
   if(current(controller,generation))close('uncertain','network')
  }finally{if(active.current===controller)active.current=null}
 },[close,current,broadcast])
 const actorChanged=useCallback(()=>{close('checking');void check(true)},[check,close])
 const refresh=useCallback(()=>{if(live.current.kind!=='ready')return;epoch.current++;active.current?.abort();active.current=null;activity.current?.abort();activity.current=null;void check(false)},[check])
 useEffect(()=>{
  disposed.current=false
  const initialEpoch=epoch.current
  queueMicrotask(()=>{if(!disposed.current&&epoch.current===initialEpoch)void check(true)})
  const notice=()=>{flushSync(()=>close('checking'));void check(true)}
  const hidden=()=>{if(document.hidden)flushSync(()=>close('checking'))
   else void check(live.current.kind!=='ready')}
  const focus=()=>{if(document.hidden)return;const value=live.current
   if(value.kind==='ready'&&value.status.mode==='OFF'){
    // Native file chooser retains only its mounted content-free lease; the entire workspace is visually and accessibly concealed until fresh actor verification.
    flushSync(()=>setConcealing(true));epoch.current++;active.current?.abort();active.current=null;activity.current?.abort();activity.current=null
    void check(false);return
   }
   if(value.kind==='ready'){void check(true);return}
   void check(true)
  }
  const pagehide=()=>{flushSync(()=>close('checking'))}
  const pageshow=(event:PageTransitionEvent)=>{if(event.persisted)notice()}
  const offline=()=>{flushSync(()=>close(unresolvedManualLock||unresolvedLogout?'uncertain':'error','network'))}
  const online=()=>{void check(true)}
  const input=(event:Event)=>{
   if(!event.isTrusted||document.hidden||event instanceof KeyboardEvent&&event.repeat)return
   const value=live.current
   if(value.kind!=='ready'||activity.current||!shouldReportActivity(value.status.mode,value.deadlineAt,performance.now(),lastActivity.current))return
   active.current?.abort();active.current=null
   const controller=new AbortController(),generation=epoch.current
   const started=performance.now();activity.current=controller;lastActivity.current=started
   void reportActivity(value.actorId,controller.signal).then(status=>{
    if(!current(controller,generation))return
    if(status.state==='LOCKED'){resolveLocked(status);broadcast();return}
    const next=live.current
    if(next.kind==='ready'&&next.actorId===value.actorId)publish({...next,status,deadlineAt:deadlineFromServer(status,started)})
   }).catch(error=>{
    if(!current(controller,generation))return
    if(isLocked(error)){close('checking');void check(true)}else if(isExpired(error))close('login');else close('error','network')
   }).finally(()=>{if(activity.current===controller)activity.current=null})
  }
  try{channel.current=new BroadcastChannel(channelName);channel.current.onmessage=event=>{if(event.data==='pending'){unresolvedManualLock=true;notice()}else if(event.data==='logout-pending'){unresolvedLogout=true;notice()}else if(event.data==='recheck')notice()}}catch{/* server state checks remain authoritative */}
  window.addEventListener(PSYCHOLOGIST_LOCK_NOTICE,notice);window.addEventListener('focus',focus);window.addEventListener('pagehide',pagehide);window.addEventListener('pageshow',pageshow)
  document.addEventListener('visibilitychange',hidden);window.addEventListener('offline',offline);window.addEventListener('online',online)
  document.addEventListener('pointerdown',input,{capture:true,passive:true});document.addEventListener('wheel',input,{capture:true,passive:true});document.addEventListener('keydown',input,true)
  return()=>{
   disposed.current=true;stop();channel.current?.close();channel.current=null
   window.removeEventListener(PSYCHOLOGIST_LOCK_NOTICE,notice);window.removeEventListener('focus',focus);window.removeEventListener('pagehide',pagehide);window.removeEventListener('pageshow',pageshow)
   document.removeEventListener('visibilitychange',hidden);window.removeEventListener('offline',offline);window.removeEventListener('online',online)
   document.removeEventListener('pointerdown',input,true);document.removeEventListener('wheel',input,true);document.removeEventListener('keydown',input,true)
  }
 },[broadcast,check,close,current,publish,resolveLocked,stop])
 useEffect(()=>{
  if(gate.kind!=='ready')return
  const deadline=gate.deadlineAt
  timer.current=window.setTimeout(()=>{
   const value=live.current
   if(value.kind!=='ready'||document.hidden)return
   void check(false)
  },checkDelay(gate.status.mode,deadline,performance.now()))
  // A stalled poll must not delay local concealment at the last verified deadline.
  if(deadline!==null)deadlineTimer.current=window.setTimeout(()=>{
   const value=live.current
   if(value.kind==='ready'&&value.deadlineAt===deadline){flushSync(()=>close('checking'));void check(true)}
  },Math.max(0,deadline-performance.now()))
  return()=>{window.clearTimeout(timer.current);window.clearTimeout(deadlineTimer.current)}
 },[check,close,gate])
 const retry=useCallback(()=>{void check(true)},[check])
 return {gate,concealing,lock,unlock,signOut,retry,actorChanged,refresh}
}
