import {useLayoutEffect,useRef,useState} from 'react'
import {flushSync} from 'react-dom'
import {getSession} from '@/entities/session'
import {ApiError} from '@/shared/api/http'
import {createExternalMethod,getExternalMethods,getExternalMethodVersion,publishExternalMethodVersion,methodInputSchema,type ExternalMethod,type ExternalMethodInput} from '@/entities/external-method'
import {canonicalManualDecimal} from '../../manual-results/model/manualDraft'
type RawField={key:string;label:string;min:string;max:string}
const blank=():RawField=>({key:crypto.randomUUID(),label:'',min:'',max:''})
export function useExternalMethods(actorId:string,selectedId:string,select:(id:string)=>void,accessBoundary:()=>void){
 const [page,setPage]=useState(1),[epoch,setEpoch]=useState(0),[data,setData]=useState<Awaited<ReturnType<typeof getExternalMethods>>|null>(null)
 const [error,setError]=useState(false),[chosen,setChosen]=useState<ExternalMethod|null>(null)
 const [editor,setEditor]=useState<'new'|'version'|null>(null),[title,setTitle]=useState(''),[fields,setFields]=useState<RawField[]>(()=>[blank()])
 const [pendingCreate,setPendingCreate]=useState<{clientRequestId:string;input:ExternalMethodInput}|null>(null)
 const [confirm,setConfirm]=useState(false),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false)
 const controller=useRef<AbortController|null>(null),selectionRead=useRef<AbortController|null>(null),retired=useRef(false),callbacks=useRef({select,accessBoundary})
 useLayoutEffect(()=>{callbacks.current={select,accessBoundary}},[select,accessBoundary])
 async function verify(signal:AbortSignal){const session=await getSession(signal);signal.throwIfAborted();if(!session||session.id!==actorId)throw new ApiError(401,'SESSION_CHANGED')}
 useLayoutEffect(()=>{
  function retire(){retired.current=true;controller.current?.abort();selectionRead.current?.abort();flushSync(()=>{setData(null);setChosen(null);setEditor(null);setFields([]);setTitle('');setConfirm(false);setBusy(false);setPendingCreate(null)})}
  const show=(e:PageTransitionEvent)=>{if(e.persisted)retire()}
  window.addEventListener('focus',retire);window.addEventListener('pagehide',retire);window.addEventListener('pageshow',show);document.addEventListener('visibilitychange',retire)
  return()=>{controller.current?.abort();selectionRead.current?.abort();window.removeEventListener('focus',retire);window.removeEventListener('pagehide',retire);window.removeEventListener('pageshow',show);document.removeEventListener('visibilitychange',retire)}
 },[])
 useLayoutEffect(()=>{
  if(retired.current||document.hidden)return
  const request=new AbortController();controller.current=request
  void (async()=>{try{const list=await getExternalMethods(actorId,page,request.signal);await verify(request.signal);if(!request.signal.aborted&&!retired.current)setData(list)}
  catch(e){if(request.signal.aborted||retired.current)return;if(e instanceof ApiError&&(e.status===401||e.status===403||e.code==='SESSION_CHANGED'))callbacks.current.accessBoundary();else setError(true)}
  finally{if(controller.current===request)controller.current=null}})()
  return()=>request.abort()
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[actorId,page,epoch])
 useLayoutEffect(()=>{
  if(!selectedId||retired.current||document.hidden)return
  const request=new AbortController();selectionRead.current=request
  void (async()=>{try{
   const method=await getExternalMethodVersion(actorId,selectedId,request.signal);await verify(request.signal)
   if(!request.signal.aborted&&!retired.current)setChosen(method)
  }catch(e){if(!request.signal.aborted&&!retired.current){if(e instanceof ApiError&&(e.status===401||e.status===403||e.code==='SESSION_CHANGED'))callbacks.current.accessBoundary();else setError(true)}}})()
  return()=>request.abort()
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[actorId,selectedId,epoch])
 function choose(id:string){const item=data?.items.find(m=>m.versionId===id)??(chosen?.versionId===id?chosen:null);setChosen(item);callbacks.current.select(item?.versionId??'')}
 function start(kind:'new'|'version'){
  if(kind==='version'&&!chosen)return
  setEditor(kind);setPendingCreate(null);setConfirm(false);setError(false);setTitle(kind==='version'?chosen!.title:'');setFields(kind==='version'?chosen!.fields.map(f=>({key:f.id,label:f.label,min:f.min,max:f.max})):[blank()])
 }
 const parsed=methodInputSchema.safeParse({title:title.trim(),fields:fields.map(f=>({label:f.label.trim(),min:canonicalManualDecimal(f.min),max:canonicalManualDecimal(f.max)}))})
 async function save(){
  if(!parsed.success||!editor||!confirm||busy||retired.current||document.hidden||controller.current)return
  const request=new AbortController();controller.current=request;setBusy(true);setError(false)
  const frozen=editor==='new'?{clientRequestId:crypto.randomUUID(),input:parsed.data}:null;if(frozen)setPendingCreate(frozen)
  try{await verify(request.signal);const result=frozen?await createExternalMethod(actorId,frozen.input,frozen.clientRequestId,request.signal):await publishExternalMethodVersion(actorId,chosen!.methodId,chosen!.versionId,parsed.data,request.signal);await verify(request.signal)
   if(request.signal.aborted||retired.current)return
   setChosen(result);callbacks.current.select(result.versionId);setPendingCreate(null);setEditor(null);setConfirm(false);setData(null);setEpoch(n=>n+1)
  }catch(e){if(request.signal.aborted||retired.current)return;if(e instanceof ApiError&&(e.status===401||e.status===403||e.code==='SESSION_CHANGED'))callbacks.current.accessBoundary();else if(!(e instanceof ApiError)||e.status>=500){setUncertain(true);setEditor(null);setConfirm(false);setData(null);setEpoch(n=>n+1)}else{setPendingCreate(null);setError(true);setConfirm(false)}}
  finally{if(controller.current===request)controller.current=null;if(!request.signal.aborted&&!retired.current)setBusy(false)}
 }
 async function retryCreate(){
  if(!pendingCreate||!uncertain||!data||busy||controller.current||retired.current||document.hidden)return
  const request=new AbortController();controller.current=request;setBusy(true);setError(false)
  try{await verify(request.signal);const result=await createExternalMethod(actorId,pendingCreate.input,pendingCreate.clientRequestId,request.signal);await verify(request.signal)
   if(request.signal.aborted||retired.current)return
   setChosen(result);callbacks.current.select(result.versionId);setPendingCreate(null);setUncertain(false);setData(null);setEpoch(n=>n+1)
  }catch(e){if(!request.signal.aborted&&!retired.current){if(e instanceof ApiError&&(e.status===401||e.status===403||e.code==='SESSION_CHANGED'))callbacks.current.accessBoundary();else setError(true)}}
  finally{if(controller.current===request)controller.current=null;if(!request.signal.aborted&&!retired.current)setBusy(false)}
 }
 function changePage(next:number){setData(null);setError(false);setPage(next)}
 return {data,page,error,chosen,editor,title,setTitle,fields,setFields,add:()=>setFields(f=>[...f,blank()]),remove:(key:string)=>setFields(f=>f.filter(x=>x.key!==key)),confirm,setConfirm,busy,uncertain,pendingCreate,retryCreate,clearUncertain:()=>{setUncertain(false);setPendingCreate(null)},valid:parsed.success,choose,start,close:()=>{setEditor(null);setConfirm(false)},save,changePage,retry:()=>{setError(false);setData(null);setEpoch(n=>n+1)}}
}