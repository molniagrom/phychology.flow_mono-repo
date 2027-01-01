import {useCallback,useEffect,useRef,useState} from 'react'
import {flushSync} from 'react-dom'
import {ApiError} from '@/shared/api/http'
import {getAdminCatalog,getPsychCatalog,getCatalogBlocks,getSavedTests,getCatalogDraft,mutateCatalog,changeSavedTest,verifyCatalogActor,type CatalogActor,type CatalogStatus,type CatalogMutation,type SavedKind,type CatalogDraft} from '@/entities/external-test-catalog'
import {getPublishedTemplates} from '@/entities/test-template'
type Mode='catalog'|'saved'|'blocks'
type CatalogData=Awaited<ReturnType<typeof getAdminCatalog>>|Awaited<ReturnType<typeof getPsychCatalog>>|Awaited<ReturnType<typeof getCatalogBlocks>>|Awaited<ReturnType<typeof getSavedTests>>
type Failure='load'|'conflict'|'invalid'|'uncertain'|'auth'
type Pending=CatalogMutation|{kind:'SAVED';savedKind:SavedKind;id:string;save:boolean}
const auth=(e:unknown)=>e instanceof ApiError&&(e.status===401||e.status===403||e.status===423||e.code==='SESSION_CHANGED')
export function useExternalCatalog(actor:CatalogActor,mode:Mode,verified:boolean,accessBoundary:()=>void){
 const [data,setData]=useState<CatalogData|null>(null),[draft,setDraft]=useState<CatalogDraft|null>(null)
 const [page,setPage]=useState(1),[status,setStatus]=useState<CatalogStatus>('ALL'),[search,setSearch]=useState(''),[epoch,setEpoch]=useState(0)
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[failure,setFailure]=useState<Failure|null>(null),[notice,setNotice]=useState(false),[pending,setPending]=useState<Pending|null>(null),[checked,setChecked]=useState(false)
 const [builtPage,setBuiltPage]=useState(1),[built,setBuilt]=useState<Awaited<ReturnType<typeof getPublishedTemplates>>|null>(null)
 const frozen=useRef<Pending|null>(null),operation=useRef<AbortController|null>(null),reader=useRef<AbortController|null>(null),generation=useRef(0),live=useRef(false),boundary=useRef(accessBoundary)
 const actorId=actor.id,role=actor.role
 const [previousVerified,setPreviousVerified]=useState(verified)
 if(previousVerified!==verified){setPreviousVerified(verified);if(!verified){setData(null);setDraft(null);setBuilt(null);setLoading(true);setBusy(false);setChecked(false);setNotice(false);setFailure(pending?'uncertain':null)}}
 const retire=useCallback((retain=false)=>{
  live.current=false;generation.current++;operation.current?.abort();reader.current?.abort();operation.current=null;reader.current=null
  setData(null);setDraft(null);setBuilt(null);setLoading(true);setBusy(false);if(!retain)frozen.current=null;setPending(retain?frozen.current:null);setChecked(false);setNotice(false);setFailure(retain&&frozen.current?'uncertain':null)
 },[])
 useEffect(()=>{boundary.current=accessBoundary},[accessBoundary])
 useEffect(()=>{
  if(!verified||document.hidden)return
  const controller=new AbortController();reader.current=controller;live.current=true;const token=++generation.current
  const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(15000)])
  const valid=()=>live.current&&generation.current===token&&!controller.signal.aborted
  const a={role,id:actorId}
  void (async()=>{
   try{
    await verifyCatalogActor(a,signal)
    const result=mode==='blocks'?await getCatalogBlocks(a,page,signal):mode==='saved'?await getSavedTests(a,page,signal):role==='ADMIN'?await getAdminCatalog(a,page,status,search,signal):await getPsychCatalog(a,page,search,signal)
    const builtList=mode==='saved'?await getPublishedTemplates(a,builtPage,signal):null
    await verifyCatalogActor(a,signal)
    if(valid()){setData(result);setBuilt(builtList);setLoading(false);setChecked(true)}
   }catch(e){if(valid()){setLoading(false);setData(null);setBuilt(null);if(auth(e)){retire();boundary.current()}else setFailure('load')}}
   finally{if(reader.current===controller)reader.current=null}
  })()
  const hide=()=>flushSync(()=>retire(true))
  const focus=()=>{hide();if(!document.hidden)setEpoch(n=>n+1)}
  const visibility=()=>{if(document.hidden)hide();else focus()}
  const show=(e:PageTransitionEvent)=>{if(e.persisted)focus()}
  window.addEventListener('focus',focus);window.addEventListener('pagehide',hide);window.addEventListener('pageshow',show);document.addEventListener('visibilitychange',visibility)
  return()=>{live.current=false;controller.abort();operation.current?.abort();operation.current=null;window.removeEventListener('focus',focus);window.removeEventListener('pagehide',hide);window.removeEventListener('pageshow',show);document.removeEventListener('visibilitychange',visibility)}
 },[actorId,role,mode,verified,page,status,search,epoch,builtPage,retire])
 function refresh(){setData(null);setBuilt(null);setLoading(true);setChecked(false);setNotice(false);setEpoch(n=>n+1)}
 function goPage(n:number){if(busy||pending)return;setPage(n);setData(null);setLoading(true)}
 function filter(next:CatalogStatus,value:string){if(busy||pending)return;setStatus(next);setSearch(value);setPage(1);setData(null);setLoading(true);setEpoch(n=>n+1)}
 async function openDraft(id:string){
  if(!verified||!live.current||operation.current||document.hidden||pending)return
  const controller=new AbortController(),token=generation.current;operation.current=controller;setBusy(true);setFailure(null);setDraft(null);setNotice(false)
  const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(15000)])
  const valid=()=>live.current&&token===generation.current&&!controller.signal.aborted
  try{await verifyCatalogActor(actor,signal);const value=await getCatalogDraft(actor,id,signal);await verifyCatalogActor(actor,signal);if(valid())setDraft(value)}
  catch(e){if(valid()){if(auth(e)){retire();boundary.current()}else setFailure('load')}}
  finally{if(operation.current===controller){operation.current=null;if(valid())setBusy(false)}}
 }
 async function write(op:Pending,retry=false){
  if(!verified||!live.current||operation.current||document.hidden||pending&&!retry)return
  const controller=new AbortController(),token=generation.current;operation.current=controller;frozen.current=op;setPending(op);setBusy(true);setFailure(null);setChecked(false);setNotice(false)
  const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(15000)])
  const valid=()=>live.current&&token===generation.current&&!controller.signal.aborted
  let phase:'pre'|'write'|'post'='pre'
  try{
   await verifyCatalogActor(actor,signal);if(!valid())return
   phase='write';const result=op.kind==='SAVED'?await changeSavedTest(actor,op.savedKind,op.id,op.save,signal):await mutateCatalog(actor,op,signal)
   phase='post';await verifyCatalogActor(actor,signal);if(!valid())return
   let currentDraft:CatalogDraft|null=null
   if('kind'in result&&result.kind==='draft'){
    try{const actual=await getCatalogDraft(actor,result.draft.id,signal);if(actual.baseVersionId===result.draft.baseVersionId)currentDraft=actual}catch(e){if(!(e instanceof ApiError&&e.status===404))throw e}
    await verifyCatalogActor(actor,signal);if(!valid())return
   }
   frozen.current=null;setPending(null);setFailure(null);setDraft(currentDraft);refresh();setNotice(true)
  }catch(e){
   if(!valid())return
   if(auth(e)){retire();boundary.current();return}
   if(retry||phase==='post'||phase==='write'&&(!(e instanceof ApiError)||e.status>=500||e.status===429)){setPending(op);setFailure('uncertain');if(phase==='post'){setData(null);setDraft(null);setBuilt(null);setChecked(false)}}
   else{frozen.current=null;setPending(null);setFailure(phase==='write'&&e instanceof ApiError&&e.status===409?'conflict':phase==='write'&&e instanceof ApiError&&(e.status===400||e.status===422)?'invalid':'load')}
  }finally{if(operation.current===controller){operation.current=null;if(valid())setBusy(false)}}
 }
 return {data,draft,page,status,search,loading,busy,failure,notice,pending,checked,built,builtPage,
  goPage,filter,refresh,openDraft,closeDraft:()=>{if(!busy&&!pending)setDraft(null)},write:(op:Pending)=>void write(op),retry:()=>{if(pending&&checked)void write(pending,true)},
  abandon:()=>{if(!busy&&checked){frozen.current=null;setPending(null);setFailure(null);setDraft(null)}},
  changeBuiltPage:(value:number)=>{if(!busy&&!pending){setBuilt(null);setData(null);setLoading(true);setBuiltPage(value)}}
 }
}
