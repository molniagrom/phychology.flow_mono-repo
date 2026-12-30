import {useCallback,useEffect,useRef,useState} from 'react'

/** One request at a time; abort and invalidate its generation on route or document retirement. */
export function usePrivateAction(){
 const mounted=useRef(false),active=useRef<AbortController|null>(null),generation=useRef(0)
 const [busy,setBusy]=useState(false)
 const cancel=useCallback(()=>{
  generation.current++;active.current?.abort();active.current=null
  if(mounted.current)setBusy(false)
 },[])
 useEffect(()=>{
  mounted.current=true
  window.addEventListener('pagehide',cancel)
  return()=>{window.removeEventListener('pagehide',cancel);mounted.current=false;cancel()}
 },[cancel])
 async function run<T>(fn:(signal:AbortSignal)=>Promise<T>,success:(result:T)=>void,failure:(error:unknown)=>void){
  if(!mounted.current||active.current)return
  const controller=new AbortController(),epoch=++generation.current
  active.current=controller;setBusy(true)
  const valid=()=>mounted.current&&!controller.signal.aborted&&generation.current===epoch
  try{const result=await fn(controller.signal);if(valid())success(result)}
  catch(error){if(valid())failure(error)}
  finally{if(active.current===controller){active.current=null;if(valid())setBusy(false)}}
 }
 return {busy,run,cancel}
}
