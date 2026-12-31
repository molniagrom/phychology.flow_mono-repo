import {useCallback,useEffect,useRef,useState} from 'react'
import {getSession} from '@/entities/session'
import {getLockPreference,saveLockPreference,type LockPreference,type AutoLockMode} from '@/entities/psychologist-lock'
import {ApiError} from '@/shared/api/http'
type ErrorKind='load'|'conflict'|'save'|null
type Form={state:'loading'|'ready'|'saving'|'error';baseline:LockPreference|null;draft:AutoLockMode|null;error:ErrorKind}
const initial:Form={state:'loading',baseline:null,draft:null,error:null}
export function useLockPreferences(actorId:string,onAccessChanged:()=>void,onStatusChanged:()=>void){
 const [form,setForm]=useState<Form>(initial)
 const active=useRef<AbortController|null>(null),generation=useRef(0),live=useRef(false)
 const current=useCallback((controller:AbortController,epoch:number)=>live.current&&!controller.signal.aborted&&generation.current===epoch,[ ])
 const verify=useCallback(async(signal:AbortSignal)=>{
  const actor=await getSession(signal)
  if(actor?.id!==actorId)throw new ApiError(409,'SESSION_CHANGED')
 },[actorId])
 const boundary=(error:unknown)=>error instanceof ApiError&&(error.status===401||error.status===403||error.status===423||error.code==='SESSION_CHANGED')
 const load=useCallback(async()=>{
  active.current?.abort();const controller=new AbortController();active.current=controller;const epoch=++generation.current
  setForm(initial)
  try{
   await verify(controller.signal)
   const value=await getLockPreference(actorId,controller.signal)
   await verify(controller.signal)
   if(current(controller,epoch))setForm({state:'ready',baseline:value,draft:value.autoLockMode,error:null})
  }catch(error){
   if(!current(controller,epoch))return
   if(boundary(error)){onAccessChanged();return}
   setForm({...initial,state:'error',error:'load'})
  }finally{if(active.current===controller)active.current=null}
 },[actorId,current,onAccessChanged,verify])
 const retire=useCallback(()=>{live.current=false;generation.current++;active.current?.abort();active.current=null},[])
 useEffect(()=>{live.current=true;void load();return retire},[load,retire])
 function onModeChange(mode:AutoLockMode){if(form.state==='ready')setForm(value=>({...value,draft:mode,error:null}))}
 async function onSave(){
  if(active.current||form.state!=='ready'||!form.baseline||!form.draft||form.draft===form.baseline.autoLockMode||document.hidden)return
  const desired=form.draft,revision=form.baseline.revision,controller=new AbortController(),epoch=++generation.current
  active.current=controller;setForm(value=>({...value,state:'saving',error:null}))
  try{
   await verify(controller.signal)
   const value=await saveLockPreference(actorId,revision,desired,controller.signal)
   await verify(controller.signal)
   if(!current(controller,epoch))return
   setForm({state:'ready',baseline:value,draft:value.autoLockMode,error:null});onStatusChanged()
  }catch(error){
   if(!current(controller,epoch))return
   if(boundary(error)){onAccessChanged();return}
   setForm(value=>({...value,state:'error',error:error instanceof ApiError&&error.code==='SETTINGS_CONFLICT'?'conflict':'save'}))
   onStatusChanged()
  }finally{if(active.current===controller)active.current=null}
 }
 return {state:form.state,mode:form.baseline?.autoLockMode??null,draft:form.draft,dirty:form.draft!==null&&form.draft!==form.baseline?.autoLockMode,error:form.error,onModeChange,onSave:()=>void onSave(),onRetry:()=>void load()}
}
