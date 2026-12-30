import {useLayoutEffect,useRef,useState} from 'react'
import {flushSync} from 'react-dom'
import {ApiError} from '@/shared/api/http'
import {getSession} from '@/entities/session'
import {releaseHistoricalResult} from '@/entities/manual-results'
export function useHistoricalRelease(scope:{actorId:string;cardId:string},recordId:string,source:'MANUAL_HISTORY'|'EXTERNAL_HISTORY',refresh:()=>void,accessBoundary:()=>void){
 const [state,setState]=useState<'idle'|'confirm'|'saving'|'uncertain'|'failed'|'retired'>('idle')
 const active=useRef<AbortController|null>(null),retired=useRef(false),callbacks=useRef({refresh,accessBoundary})
 useLayoutEffect(()=>{callbacks.current={refresh,accessBoundary}},[refresh,accessBoundary])
 useLayoutEffect(()=>{
  function retire(){retired.current=true;active.current?.abort();flushSync(()=>setState('retired'))}
  const show=(event:PageTransitionEvent)=>{if(event.persisted)retire()}
  window.addEventListener('focus',retire);window.addEventListener('pagehide',retire);window.addEventListener('pageshow',show);document.addEventListener('visibilitychange',retire)
  return()=>{active.current?.abort();window.removeEventListener('focus',retire);window.removeEventListener('pagehide',retire);window.removeEventListener('pageshow',show);document.removeEventListener('visibilitychange',retire)}
 },[])
 async function release(){
  if(retired.current||document.hidden||active.current||state!=='confirm')return
  const controller=new AbortController();active.current=controller;setState('saving')
  async function verify(){const actual=await getSession(controller.signal);controller.signal.throwIfAborted();if(!actual||actual.id!==scope.actorId)throw new ApiError(401,'SESSION_CHANGED')}
  try{await verify();await releaseHistoricalResult(scope,recordId,controller.signal,source);await verify();if(!controller.signal.aborted&&!retired.current)callbacks.current.refresh()}
  catch(error){
   if(controller.signal.aborted||retired.current)return
   if(error instanceof ApiError&&(error.status===401||error.status===403||error.code==='SESSION_CHANGED')){retired.current=true;setState('retired');callbacks.current.accessBoundary();return}
   setState(!(error instanceof ApiError)||error.status>=500?'uncertain':'failed')
  }finally{if(active.current===controller)active.current=null}
 }
 return {state,confirm:()=>setState('confirm'),cancel:()=>setState('idle'),release,refresh}
}