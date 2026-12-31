import {useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react'
import {flushSync} from 'react-dom'
import {ApiError,ProtocolError} from '@/shared/api/http'
import {confirmStageTransition,type StageTransitionContext,type StageTransitionInput,type StageTransitionReceipt} from '@/entities/stage-transition'
import {loadVerifiedStageContext,type StageScope} from './stageTransitionAccess'
type Phase='loading'|'ready'|'review'|'committing'|'uncertain'|'error'|'success'|'retired'
type ErrorKind='load'|'conflict'|'invalid'|'uncertain'|null
type Frozen={input:StageTransitionInput;fromStageId:string;protocolVersionId:string}
type ViewState={state:Phase;context:StageTransitionContext|null;targetStageId:string;receipt:StageTransitionReceipt|null;error:ErrorKind;checked:boolean}
const blank=(state:Phase,error:ErrorKind=null):ViewState=>({state,context:null,targetStageId:'',receipt:null,error,checked:false})
const boundary=(error:unknown)=>error instanceof ApiError&&(error.status===401||error.status===403||error.status===423||error.code==='SESSION_CHANGED')
export function useStageTransition({scope,verified,accessBoundary,close}:{scope:StageScope;verified:boolean;accessBoundary:()=>void;close:()=>void}){
 const {actorId,cardId,protocolVersionId}=scope
 const [view,setView]=useState<ViewState>(()=>blank('loading'))
 const latest=useRef(view),pending=useRef<Frozen|null>(null),active=useRef<AbortController|null>(null),generation=useRef(0),mounted=useRef(false)
 const accessRef=useRef(accessBoundary),verifiedRef=useRef(verified)
 useEffect(()=>{accessRef.current=accessBoundary},[accessBoundary])
 const publish=useCallback((next:ViewState)=>{latest.current=next;setView(next)},[])
 const stop=useCallback(()=>{generation.current++;active.current?.abort();active.current=null},[])
 const retire=useCallback((clearAttempt=false)=>{
  stop();if(clearAttempt)pending.current=null
  publish(pending.current?blank('uncertain','uncertain'):blank('retired'))
 },[publish,stop])
 useLayoutEffect(()=>{verifiedRef.current=verified;if(!verified)retire()},[verified,retire])
 const isCurrent=useCallback((controller:AbortController,token:number)=>mounted.current&&verifiedRef.current&&generation.current===token&&!controller.signal.aborted&&!document.hidden,[ ])
 const authBoundary=useCallback(()=>{retire(true);accessRef.current()},[retire])
 const load=useCallback(async()=>{
  if(!verifiedRef.current||document.hidden||active.current)return
  const controller=new AbortController();active.current=controller;const token=++generation.current
  const attempt=pending.current
  if(!attempt)publish(blank('loading'))
  else publish({...blank('uncertain','uncertain'),targetStageId:attempt.input.targetStageId})
  try{
   const context=await loadVerifiedStageContext({actorId,cardId,protocolVersionId},AbortSignal.any([controller.signal,AbortSignal.timeout(15_000)]))
   if(!isCurrent(controller,token))return
   if(attempt)publish({state:'uncertain',context,targetStageId:attempt.input.targetStageId,receipt:null,error:'uncertain',checked:true})
   else publish({...blank('ready'),context})
  }catch(error){
   if(!isCurrent(controller,token))return
   if(boundary(error)){authBoundary();return}
   publish(attempt?{...blank('uncertain','uncertain'),targetStageId:attempt.input.targetStageId}:blank('error','load'))
  }finally{if(active.current===controller)active.current=null}
 },[actorId,cardId,protocolVersionId,isCurrent,publish,authBoundary])
 useEffect(()=>{
  mounted.current=true
  const initial=generation.current
  queueMicrotask(()=>{if(mounted.current&&generation.current===initial)void load()})
  const hide=()=>{flushSync(()=>retire())}
  const visible=()=>{if(document.hidden)hide()}
  const show=(event:PageTransitionEvent)=>{if(event.persisted)hide()}
  window.addEventListener('focus',hide);window.addEventListener('pagehide',hide);window.addEventListener('pageshow',show);document.addEventListener('visibilitychange',visible)
  return()=>{mounted.current=false;stop();pending.current=null;window.removeEventListener('focus',hide);window.removeEventListener('pagehide',hide);window.removeEventListener('pageshow',show);document.removeEventListener('visibilitychange',visible)}
 },[load,retire,stop])
 function onTargetChange(id:string){const current=latest.current;if(current.state!=='ready'||!current.context||active.current)return
  if(id!==''&&(id===current.context.currentStageId||!current.context.stages.some(stage=>stage.id===id)))return
  publish({...current,targetStageId:id,error:null})}
 function onReview(){const current=latest.current;if(!verified||document.hidden||current.state!=='ready'||!current.context||!current.targetStageId||active.current)return
  if(current.targetStageId===current.context.currentStageId||!current.context.stages.some(stage=>stage.id===current.targetStageId))return
  publish({...current,state:'review',error:null})}
 function onBack(){const current=latest.current;if(current.state==='review'&&!active.current)publish({...current,state:'ready'})}
 async function commit(){
  const current=latest.current
  if(!verifiedRef.current||document.hidden||active.current)return
  const replay=current.state==='uncertain'
  if(replay&&(!current.checked||!pending.current)||!replay&&current.state!=='review')return
  if(!replay&&current.context&&current.targetStageId)pending.current={input:{clientRequestId:crypto.randomUUID(),expectedStageRevision:current.context.stageRevision,targetStageId:current.targetStageId},fromStageId:current.context.currentStageId,protocolVersionId:current.context.protocolVersionId}
  const attempt=pending.current
  if(!attempt)return
  // This exact immutable key and preview revision survive ambiguous responses in the same verified card.
  const controller=new AbortController();active.current=controller;const token=++generation.current
  publish({...current,state:'committing',checked:false,error:null})
  let phase:'preflight'|'confirm'|'postflight'='preflight'
  try{
   const fresh=await loadVerifiedStageContext({actorId,cardId,protocolVersionId},AbortSignal.any([controller.signal,AbortSignal.timeout(15_000)]))
   if(!isCurrent(controller,token))return
   if(!replay&&(fresh.stageRevision!==attempt.input.expectedStageRevision||fresh.currentStageId!==attempt.fromStageId)){pending.current=null;publish(blank('error','conflict'));return}
   phase='confirm'
   const receipt=await confirmStageTransition(actorId,cardId,attempt.input,attempt,AbortSignal.any([controller.signal,AbortSignal.timeout(15_000)]))
   phase='postflight'
   const context=await loadVerifiedStageContext({actorId,cardId,protocolVersionId},AbortSignal.any([controller.signal,AbortSignal.timeout(15_000)]))
   if(!isCurrent(controller,token))return
   if(context.stageRevision<receipt.toRevision||context.stageRevision===receipt.toRevision&&context.currentStageId!==receipt.toStageId)throw new ProtocolError()
   pending.current=null;publish({state:'success',context,targetStageId:receipt.toStageId,receipt,error:null,checked:false})
  }catch(error){
   if(!isCurrent(controller,token))return
   if(boundary(error)){authBoundary();return}
   if(!replay&&phase==='preflight'){pending.current=null;publish(blank('error','load'));return}
   // Only a definitive response from the first commit can abandon that key. A replay failure or
   // failed verification after commit does not prove absence of a previously committed transition.
   if(!replay&&phase==='confirm'&&error instanceof ApiError&&(error.code==='STAGE_TRANSITION_CONFLICT'||error.status===422)){
    pending.current=null;publish(blank('error',error.code==='STAGE_TRANSITION_CONFLICT'?'conflict':'invalid'));return
   }
   publish({...latest.current,state:'uncertain',receipt:null,error:'uncertain',checked:false})
  }finally{if(active.current===controller)active.current=null}
 }
 function onClose(){
  if(latest.current.state==='committing'||pending.current&&(!latest.current.checked||!!active.current))return
  pending.current=null;stop();close()
 }
 return {...(verified?view:blank('retired')),onTargetChange,onReview,onBack,onConfirm:()=>void commit(),onCheck:()=>void load(),onRetry:()=>void commit(),onClose}
}
