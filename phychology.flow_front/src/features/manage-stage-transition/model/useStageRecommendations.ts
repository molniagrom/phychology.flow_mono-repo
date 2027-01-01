import {useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react'
import {flushSync} from 'react-dom'
import {getSession} from '@/entities/session'
import {getRecommendations,saveRecommendations} from '@/entities/stage-transition/api/recommendationApi'
import type {RecommendationSource} from '@/entities/stage-transition/model/recommendationSchemas'
import type {PublishedProtocol} from '@/entities/protocol'
import {ApiError} from '@/shared/api/http'
import {sourceKey,sourceInput,isBlockedRecommendation} from './recommendationDraft'
import {useRecommendationCatalog} from './useRecommendationCatalog'
type State='idle'|'loading'|'ready'|'saving'|'error'|'retired'
type ErrorKind='load'|'conflict'|'invalid'|'uncertain'|null
type View={stageId:string;state:State;items:RecommendationSource[];baseline:RecommendationSource[];revision:number;error:ErrorKind}
const blank=(state:State='idle',stageId='',error:ErrorKind=null):View=>({stageId,state,items:[],baseline:[],revision:0,error})
const equal=(a:RecommendationSource[],b:RecommendationSource[])=>JSON.stringify(a)===JSON.stringify(b)
export function useStageRecommendations(actorId:string,protocol:PublishedProtocol,verified:boolean,accessBoundary:()=>void,close:()=>void){
 const [view,setView]=useState<View>(()=>blank()),[previousVerified,setPreviousVerified]=useState(verified),latest=useRef(view),active=useRef<AbortController|null>(null),alive=useRef(false),epoch=useRef(0),boundaryRef=useRef(accessBoundary),verifiedRef=useRef(verified)
 if(previousVerified!==verified){setPreviousVerified(verified);if(!verified)setView(blank('retired'))}
 useEffect(()=>{boundaryRef.current=accessBoundary},[accessBoundary])
 const publish=useCallback((next:View)=>{latest.current=next;setView(next)},[])
 const stop=useCallback(()=>{epoch.current++;active.current?.abort();active.current=null},[])
 const retire=useCallback(()=>{stop();publish(blank('retired'))},[stop,publish])
 const boundary=useCallback(()=>{retire();boundaryRef.current()},[retire])
 const verify=async(signal:AbortSignal)=>{if((await getSession(signal))?.id!==actorId)throw new ApiError(409,'SESSION_CHANGED')}
 const valid=(controller:AbortController,token:number)=>alive.current&&verifiedRef.current&&!document.hidden&&epoch.current===token&&!controller.signal.aborted
 const auth=(e:unknown)=>e instanceof ApiError&&(e.status===401||e.status===403||e.status===423||e.code==='SESSION_CHANGED')
 useEffect(()=>{
  alive.current=true
  const hide=()=>flushSync(retire)
  const visibility=()=>{if(document.hidden)hide()}
  const show=(e:PageTransitionEvent)=>{if(e.persisted)hide()}
  window.addEventListener('focus',hide);window.addEventListener('pagehide',hide);window.addEventListener('pageshow',show);document.addEventListener('visibilitychange',visibility)
  return()=>{alive.current=false;stop();window.removeEventListener('focus',hide);window.removeEventListener('pagehide',hide);window.removeEventListener('pageshow',show);document.removeEventListener('visibilitychange',visibility)}
 },[retire,stop])
 useLayoutEffect(()=>{verifiedRef.current=verified;if(!verified){stop();latest.current=blank('retired')}},[verified,stop])
 async function load(stageId:string){
  if(!verified||document.hidden||active.current||!protocol.stages.some(s=>s.id===stageId))return
  const controller=new AbortController(),signal=AbortSignal.any([controller.signal,AbortSignal.timeout(20_000)]);active.current=controller;const token=++epoch.current
  publish(blank('loading',stageId))
  try{
   await verify(signal)
   const result=await getRecommendations(actorId,protocol.versionId,stageId,signal)
   await verify(signal)
   if(valid(controller,token))publish({stageId,state:'ready',items:result.items,baseline:result.items,revision:result.revision,error:null})
  }catch(e){if(!valid(controller,token))return;if(auth(e)){boundary();return}publish(blank('error',stageId,'load'))}
  finally{if(active.current===controller)active.current=null}
 }
 function onStageChange(stageId:string){if(!verified||active.current||!equal(latest.current.items,latest.current.baseline))return;if(!stageId){publish(blank());return}void load(stageId)}
 const add=(source:RecommendationSource)=>{const current=latest.current;if(current.state!=='ready'||current.items.length>=20||current.items.some(i=>sourceKey(i)===sourceKey(source)))return false;publish({...current,items:[...current.items,source],error:null});return true}
 const catalog=useRecommendationCatalog(actorId,verified&&view.state==='ready',add,boundary)
 function onRemove(key:string){const current=latest.current;if(current.state==='ready')publish({...current,items:current.items.filter(i=>sourceKey(i)!==key)})}
 function onReset(){const current=latest.current;if(current.state==='ready')publish({...current,items:current.baseline,error:null})}
 async function save(){
  const current=latest.current
  if(!verified||document.hidden||active.current||current.state!=='ready'||current.items.some(isBlockedRecommendation)||equal(current.items,current.baseline))return
  const controller=new AbortController(),signal=AbortSignal.any([controller.signal,AbortSignal.timeout(20_000)]);active.current=controller;const token=++epoch.current
  publish({...current,state:'saving',error:null})
  let phase:'pre'|'write'|'post'='pre'
  try{
   await verify(signal);if(!valid(controller,token))return
   phase='write'
   const result=await saveRecommendations(actorId,protocol.versionId,current.stageId,current.revision,current.items.map(sourceInput),signal)
   phase='post';await verify(signal)
   if(valid(controller,token))publish({stageId:current.stageId,state:'ready',items:result.items,baseline:result.items,revision:result.revision,error:null})
  }catch(e){
   if(!valid(controller,token))return
   if(auth(e)){boundary();return}
   const error:ErrorKind=phase==='write'&&e instanceof ApiError&&e.status===409?'conflict':phase==='write'&&e instanceof ApiError&&e.status===422?'invalid':'uncertain'
   publish({...current,state:'error',error})
  }finally{if(active.current===controller)active.current=null}
 }
 const visible=verified?view:blank('retired')
 return {stageId:visible.stageId,state:visible.state,items:visible.items,catalog,dirty:!equal(visible.items,visible.baseline),error:visible.error,onStageChange,onRemove,onReset,onSave:()=>void save(),onCheck:()=>{if(latest.current.stageId)void load(latest.current.stageId);else publish(blank())},onClose:()=>{if(latest.current.state!=='saving'){stop();close()}}}
}
