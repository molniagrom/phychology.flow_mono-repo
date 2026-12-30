import {useLayoutEffect,useRef,useState} from 'react'
import {flushSync} from 'react-dom'
import {ApiError} from '@/shared/api/http'
import {getSession} from '@/entities/session'
import {readResultHistory} from '@/entities/result-history'
import {getProtocolVersion,type PublishedProtocol} from '@/entities/protocol'
import {getHistoricalFields,getHistoricalVersions,getExternalHistoricalVersions,createHistoricalResult,createExternalHistoricalResult,type HistoricalVersion,type HistoryFields,type AnyHistoricalInput,type HistoricalSource} from '@/entities/manual-results'
import type {ExternalMethod} from '@/entities/external-method/model/schemas'
import {historicalPayload,externalHistoricalPayload,type ScoreEntry} from './manualDraft'
type Scope={actorId:string;cardId:string}
type Catalog={tests:(HistoricalVersion|ExternalMethod)[];protocols:HistoricalVersion[];testTotal:number;protocolTotal:number}
export function useManualHistory(scope:Scope,accessBoundary:()=>void,onSaved:(keep:boolean)=>void){
 const {actorId,cardId}=scope
 const [catalog,setCatalog]=useState<Catalog|null>(null),[catalogError,setCatalogError]=useState(false),[catalogEpoch,setCatalogEpoch]=useState(0)
 const [source,setSource]=useState<HistoricalSource>('BUILT_IN')
 const [testPage,setTestPage]=useState(1),[protocolPage,setProtocolPage]=useState(1)
 const [testVersionId,setTestVersionId]=useState(''),[protocolVersionId,setProtocolVersionId]=useState(''),[stageId,setStageId]=useState('')
 const [protocol,setProtocol]=useState<PublishedProtocol|null>(null),[protocolError,setProtocolError]=useState(false),[protocolEpoch,setProtocolEpoch]=useState(0)
 const [fields,setFields]=useState<HistoryFields|null>(null),[fieldError,setFieldError]=useState(false),[fieldEpoch,setFieldEpoch]=useState(0)
 const [date,setDate]=useState(''),[timeZone,setTimeZone]=useState(''),[visibility,setVisibility]=useState<''|'OWNER_ONLY'|'CLIENT_VISIBLE'>('')
 const [entries,setEntries]=useState<Record<string,ScoreEntry>>({}),[requestId,setRequestId]=useState(()=>crypto.randomUUID())
 const [pending,setPending]=useState<AnyHistoricalInput|null>(null),[phase,setPhase]=useState<'edit'|'confirm'|'saving'|'uncertain'|'retired'>('edit')
 const [checked,setChecked]=useState(false)
 const [error,setError]=useState<'invalid'|'conflict'|'failed'|null>(null),[saved,setSaved]=useState(false)
 const active=useRef<AbortController|null>(null),catalogRead=useRef<AbortController|null>(null),fieldRead=useRef<AbortController|null>(null),protocolRead=useRef<AbortController|null>(null),retired=useRef(false)
 const boundary=useRef(accessBoundary),savedRef=useRef(onSaved)
 useLayoutEffect(()=>{boundary.current=accessBoundary;savedRef.current=onSaved},[accessBoundary,onSaved])
 async function verify(signal:AbortSignal){const session=await getSession(signal);signal.throwIfAborted();if(!session||session.id!==actorId)throw new ApiError(401,'SESSION_CHANGED')}
 useLayoutEffect(()=>{
  function retire(notify:boolean){
   retired.current=true;active.current?.abort();catalogRead.current?.abort();fieldRead.current?.abort();protocolRead.current?.abort()
   flushSync(()=>{setPhase('retired');setCatalog(null);setFields(null);setProtocol(null);setEntries({});setPending(null);setDate('');setTimeZone('');setVisibility('');setTestVersionId('');setProtocolVersionId('');setStageId('')})
   if(notify)boundary.current()
  }
  const focus=()=>retire(true),hide=()=>retire(false)
  const visible=()=>{if(document.hidden)hide();else focus()}
  const show=(event:PageTransitionEvent)=>{if(event.persisted)focus()}
  window.addEventListener('focus',focus);window.addEventListener('pagehide',hide);window.addEventListener('pageshow',show);document.addEventListener('visibilitychange',visible)
  return()=>{active.current?.abort();catalogRead.current?.abort();fieldRead.current?.abort();protocolRead.current?.abort();window.removeEventListener('focus',focus);window.removeEventListener('pagehide',hide);window.removeEventListener('pageshow',show);document.removeEventListener('visibilitychange',visible)}
 },[])
 useLayoutEffect(()=>{
  if(retired.current||document.hidden)return
  const controller=new AbortController();catalogRead.current=controller
  void (async()=>{try{
   const [tests,protocols]=await Promise.all([source==='BUILT_IN'?getHistoricalVersions({actorId,cardId},'test',testPage,controller.signal):getExternalHistoricalVersions({actorId,cardId},testPage,controller.signal),getHistoricalVersions({actorId,cardId},'protocol',protocolPage,controller.signal)])
   await verify(controller.signal)
   if(!controller.signal.aborted&&!retired.current)setCatalog({tests:tests.items,protocols:protocols.items,testTotal:tests.total,protocolTotal:protocols.total})
  }catch(error){
   if(controller.signal.aborted||retired.current)return
   if(error instanceof ApiError&&(error.status===401||error.status===403||error.code==='SESSION_CHANGED')){retired.current=true;setPhase('retired');setCatalog(null);setFields(null);boundary.current();return}
   setCatalogError(true)
  }})()
  return()=>controller.abort()
 // verify is actor-scoped and only reads current /me.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[actorId,cardId,source,testPage,protocolPage,catalogEpoch])
 useLayoutEffect(()=>{
  if(source!=='BUILT_IN'||!testVersionId||retired.current||document.hidden)return
  const controller=new AbortController();fieldRead.current=controller
  void (async()=>{try{
   const result=await getHistoricalFields({actorId,cardId},testVersionId,controller.signal);await verify(controller.signal)
   if(!controller.signal.aborted&&!retired.current)setFields(result)
  }catch(error){
   if(controller.signal.aborted||retired.current)return
   if(error instanceof ApiError&&(error.status===401||error.status===403||error.code==='SESSION_CHANGED')){retired.current=true;setPhase('retired');setCatalog(null);setFields(null);boundary.current();return}
   setFieldError(true)
  }})()
  return()=>controller.abort()
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[actorId,cardId,source,testVersionId,fieldEpoch])
 useLayoutEffect(()=>{
  if(!protocolVersionId||retired.current||document.hidden)return
  const controller=new AbortController();protocolRead.current=controller
  void (async()=>{try{
   const result=await getProtocolVersion(actorId,protocolVersionId,controller.signal);await verify(controller.signal)
   if(!controller.signal.aborted&&!retired.current)setProtocol(result)
  }catch(error){
   if(controller.signal.aborted||retired.current)return
   if(error instanceof ApiError&&(error.status===401||error.status===403||error.code==='SESSION_CHANGED')){retired.current=true;setPhase('retired');setCatalog(null);setFields(null);setProtocol(null);boundary.current();return}
   setProtocolError(true)
  }})()
  return()=>controller.abort()
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[actorId,protocolVersionId,protocolEpoch])
 const selectedTest=catalog?.tests.find(t=>t.versionId===testVersionId)
 const selectedMethod=source==='EXTERNAL'&&selectedTest&&'fields' in selectedTest?selectedTest:null
 const base=visibility&&protocol?.versionId===protocolVersionId&&protocol.stages.some(s=>s.id===stageId)?{clientRequestId:requestId,protocolVersionId,stageId,date,timeZone,visibility}:null
 const input=base&&selectedTest?(source==='EXTERNAL'&&selectedMethod?externalHistoricalPayload({...base,methodVersionId:selectedMethod.versionId},selectedMethod,entries):source==='BUILT_IN'&&fields?.test.versionId===testVersionId?historicalPayload({...base,testVersionId},fields,entries):null):null
 function changeSource(value:HistoricalSource){if(phase!=='edit'||value===source)return;catalogRead.current?.abort();fieldRead.current?.abort();setCatalog(null);setCatalogError(false);changeTest('');setTestPage(1);setSource(value)}
 function changeTest(value:string){setTestVersionId(value);setFields(null);setEntries({});setFieldError(false);setError(null);setSaved(false)}
 function changeProtocol(value:string){setProtocolVersionId(value);setStageId('');setProtocol(null);setProtocolError(false);setError(null);setSaved(false)}
 function changeCatalog(kind:'test'|'protocol',page:number){setCatalog(null);setCatalogError(false);if(kind==='test'){changeTest('');setTestPage(page)}else{changeProtocol('');setProtocolPage(page)}}
 function editScore(id:string,entry:ScoreEntry){setEntries(old=>({...old,[id]:entry}));setSaved(false);setError(null)}
 function review(){if(!input||phase!=='edit')return;setPending(input);setChecked(false);setPhase('confirm');setError(null)}
 function cancelReview(){if(phase==='confirm'){setPending(null);setPhase('edit')}}
 async function save(keep:boolean){
  if(retired.current||document.hidden||active.current||!pending||(phase!=='confirm'&&phase!=='uncertain')||phase==='uncertain'&&!checked)return
  const controller=new AbortController();active.current=controller;setPhase('saving');setChecked(false);setError(null)
  try{
   await verify(controller.signal)
   if('methodVersionId' in pending)await createExternalHistoricalResult({actorId,cardId},pending,controller.signal);else await createHistoricalResult({actorId,cardId},pending,controller.signal)
   await verify(controller.signal)
   if(controller.signal.aborted||retired.current||document.hidden)return
   setPending(null);setRequestId(crypto.randomUUID());setDate('');setEntries({});setSaved(true);setPhase('edit');savedRef.current(keep)
  }catch(error){
   if(controller.signal.aborted||retired.current)return
   if(error instanceof ApiError&&(error.status===401||error.status===403||error.code==='SESSION_CHANGED')){retired.current=true;setPhase('retired');setCatalog(null);setFields(null);setProtocol(null);setEntries({});setPending(null);boundary.current();return}
   if(phase==='uncertain'||!(error instanceof ApiError)||error.status>=500||error.status===429){setPhase('uncertain');return}
   if(error.status===409){setError('conflict');setPhase('uncertain');return}
   setPending(null);setPhase('edit');setError(error.status===422||error.status===400?'invalid':'failed')
  }finally{if(active.current===controller)active.current=null}
 }
 async function checkHistory(){
  if(phase!=='uncertain'||active.current||retired.current||document.hidden)return
  const controller=new AbortController();active.current=controller;setChecked(false)
  try{await readResultHistory({role:'PSYCHOLOGIST',actorId,cardId},1,controller.signal);await verify(controller.signal);if(!controller.signal.aborted&&!retired.current)setChecked(true)}
  catch(error){if(!controller.signal.aborted&&!retired.current&&error instanceof ApiError&&(error.status===401||error.status===403||error.code==='SESSION_CHANGED')){retired.current=true;setPhase('retired');setCatalog(null);setFields(null);setProtocol(null);setEntries({});setPending(null);boundary.current()}}
  finally{if(active.current===controller)active.current=null}
 }
 return {source,changeSource,selectedMethod,checked,checkHistory,catalog,catalogError,retryCatalog:()=>{setCatalogError(false);setCatalogEpoch(n=>n+1)},testPage,protocolPage,changeCatalog,testVersionId,protocolVersionId,stageId,setStageId,changeTest,changeProtocol,protocol,protocolError,retryProtocol:()=>{setProtocolError(false);setProtocolEpoch(n=>n+1)},selectedTest,
  fields,fieldError,retryFields:()=>{setFieldError(false);setFieldEpoch(n=>n+1)},date,setDate,timeZone,setTimeZone,visibility,setVisibility,entries,editScore,input,pending,phase,error,saved,review,cancelReview,save}
}