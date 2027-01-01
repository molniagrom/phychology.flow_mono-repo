import {useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react'
import {flushSync} from 'react-dom'
import {ApiError,ProtocolError} from '@/shared/api/http'
import type {StageTransitionContext,StageTransitionReceipt} from '@/entities/stage-transition'
import {getRecommendations,previewTransition,confirmTransition} from '@/entities/stage-transition/api/recommendationApi'
import type {RecommendationSource,TransitionPreview,TransitionPreviewInput,TransitionConfirmInput,TransitionResolution} from '@/entities/stage-transition/model/recommendationSchemas'
import {loadVerifiedStageContext,verifyStageActor,type StageScope} from './stageTransitionAccess'
import {createDraftRow,rowInput,sourceKey,type TransitionDraftRow,type TransitionDraftField,type ResolutionAction} from './recommendationDraft'
import {useRecommendationCatalog} from './useRecommendationCatalog'
type Phase='loading'|'ready'|'previewing'|'review'|'committing'|'uncertain'|'error'|'success'|'retired'
type ErrorKind='load'|'conflict'|'invalid'|'uncertain'|null
type Frozen={input:TransitionConfirmInput;fromStageId:string;protocolVersionId:string}
type ViewState={state:Phase;context:StageTransitionContext|null;targetStageId:string;receipt:StageTransitionReceipt|null;receiptActions:{created:number;continued:number;finished:number}|null;error:ErrorKind;checked:boolean;recommendations:RecommendationSource[];recommendationState:'idle'|'loading'|'ready'|'error';recommendationRevision:number;rows:TransitionDraftRow[];preview:TransitionPreview|null;previewInput:TransitionPreviewInput|null;resolutions:Record<string,ResolutionAction>}
const blank=(state:Phase,error:ErrorKind=null):ViewState=>({state,context:null,targetStageId:'',receipt:null,receiptActions:null,error,checked:false,recommendations:[],recommendationState:'idle',recommendationRevision:0,rows:[],preview:null,previewInput:null,resolutions:{}})
const boundary=(error:unknown)=>error instanceof ApiError&&(error.status===401||error.status===403||error.status===423||error.code==='SESSION_CHANGED')
function previewInput(view:ViewState):TransitionPreviewInput|null{
 if(!view.context||!view.targetStageId||view.recommendationState!=='ready')return null
 const items=view.rows.map(rowInput)
 if(items.some(item=>item===null))return null
 return {expectedStageRevision:view.context.stageRevision,targetStageId:view.targetStageId,expectedRecommendationsRevision:view.recommendationRevision,items:items.filter(item=>item!==null)}
}
function resolved(view:ViewState):TransitionResolution[]|null{
 if(!view.preview||!view.previewInput)return null
 const values:TransitionResolution[]=[]
 for(const item of view.preview.items){
  if(item.conflicts.length>1)return null
  if(item.conflicts.length===0){values.push({itemRequestId:item.clientRequestId,action:'CREATE',assignmentIds:[]});continue}
  const choice=view.resolutions[item.clientRequestId]
  if(choice!=='CONTINUE'&&choice!=='FINISH_AND_NEW')return null
  values.push({itemRequestId:item.clientRequestId,action:choice,assignmentIds:[item.conflicts[0].assignment.id]})
 }
 return values
}
export function useStageTransition({scope,verified,accessBoundary,close}:{scope:StageScope;verified:boolean;accessBoundary:()=>void;close:()=>void}){
 const {actorId,cardId,protocolVersionId}=scope
 const [view,setView]=useState<ViewState>(()=>blank('loading'))
 const latest=useRef(view),pending=useRef<Frozen|null>(null),active=useRef<AbortController|null>(null),generation=useRef(0),mounted=useRef(false)
 const accessRef=useRef(accessBoundary),verifiedRef=useRef(verified)
 useEffect(()=>{accessRef.current=accessBoundary},[accessBoundary])
 const publish=useCallback((next:ViewState)=>{latest.current=next;setView(next)},[])
 const stop=useCallback(()=>{generation.current++;active.current?.abort();active.current=null},[])
 const retire=useCallback((clearAttempt=false)=>{stop();if(clearAttempt)pending.current=null;publish(pending.current?blank('uncertain','uncertain'):blank('retired'))},[publish,stop])
 useLayoutEffect(()=>{verifiedRef.current=verified;if(!verified)retire()},[verified,retire])
 const isCurrent=useCallback((controller:AbortController,token:number)=>mounted.current&&verifiedRef.current&&generation.current===token&&!controller.signal.aborted&&!document.hidden,[])
 const authBoundary=useCallback(()=>{retire(true);accessRef.current()},[retire])
 const load=useCallback(async()=>{
  if(!verifiedRef.current||document.hidden||active.current)return
  const controller=new AbortController();active.current=controller;const token=++generation.current,attempt=pending.current
  publish(attempt?{...blank('uncertain','uncertain'),targetStageId:attempt.input.targetStageId}:blank('loading'))
  try{
   const context=await loadVerifiedStageContext({actorId,cardId,protocolVersionId},AbortSignal.any([controller.signal,AbortSignal.timeout(15_000)]))
   if(!isCurrent(controller,token))return
   publish(attempt?{...blank('uncertain','uncertain'),context,targetStageId:attempt.input.targetStageId,checked:true}:{...blank('ready'),context})
  }catch(error){if(!isCurrent(controller,token))return;if(boundary(error)){authBoundary();return}publish(attempt?{...blank('uncertain','uncertain'),targetStageId:attempt.input.targetStageId}:blank('error','load'))}
  finally{if(active.current===controller)active.current=null}
 },[actorId,cardId,protocolVersionId,isCurrent,publish,authBoundary])
 useEffect(()=>{
  mounted.current=true;const initial=generation.current
  queueMicrotask(()=>{if(mounted.current&&generation.current===initial)void load()})
  const hide=()=>flushSync(()=>retire()),visible=()=>{if(document.hidden)hide()},show=(e:PageTransitionEvent)=>{if(e.persisted)hide()}
  window.addEventListener('focus',hide);window.addEventListener('pagehide',hide);window.addEventListener('pageshow',show);document.addEventListener('visibilitychange',visible)
  return()=>{mounted.current=false;stop();pending.current=null;window.removeEventListener('focus',hide);window.removeEventListener('pagehide',hide);window.removeEventListener('pageshow',show);document.removeEventListener('visibilitychange',visible)}
 },[load,retire,stop])
 async function loadRecommendations(targetStageId:string){
  const v=latest.current
  if(!verifiedRef.current||document.hidden||active.current||v.state!=='ready'||!v.context||!v.context.stages.some(s=>s.id===targetStageId&&s.id!==v.context?.currentStageId))return
  const controller=new AbortController(),signal=AbortSignal.any([controller.signal,AbortSignal.timeout(15_000)]);active.current=controller;const token=++generation.current
  publish({...v,targetStageId,recommendationState:'loading',recommendations:[],rows:[],preview:null,previewInput:null,resolutions:{},error:null})
  try{
   await verifyStageActor(scope,signal)
   const settings=await getRecommendations(actorId,protocolVersionId,targetStageId,signal)
   await verifyStageActor(scope,signal)
   if(isCurrent(controller,token))publish({...latest.current,recommendationState:'ready',recommendations:settings.items,recommendationRevision:settings.revision})
  }catch(error){if(!isCurrent(controller,token))return;if(boundary(error)){authBoundary();return}publish({...latest.current,recommendationState:'error',error:'load'})}
  finally{if(active.current===controller)active.current=null}
 }
 function onTargetChange(id:string){
  const current=latest.current
  if(current.state!=='ready'||!current.context||!verifiedRef.current)return
  if(id!==''&&(id===current.context.currentStageId||!current.context.stages.some(stage=>stage.id===id)))return
  stop()
  if(!id){publish({...blank('ready'),context:current.context});return}
  void loadRecommendations(id)
 }
 const add=(source:RecommendationSource)=>{const current=latest.current;if(!verifiedRef.current||current.state!=='ready'||current.recommendationState!=='ready'||current.rows.length>=20||current.rows.some(r=>sourceKey(r.source)===sourceKey(source)))return false;publish({...current,rows:[...current.rows,createDraftRow(source)],error:null});return true}
 const catalog=useRecommendationCatalog(actorId,verified&&view.state==='ready'&&view.recommendationState==='ready',add,authBoundary)
 function onSelectRecommendation(source:RecommendationSource,selected:boolean){
  const current=latest.current;if(current.state!=='ready'||current.recommendationState!=='ready'||!current.recommendations.some(s=>sourceKey(s)===sourceKey(source)))return
  if(selected){if(source.kind==='EXTERNAL'&&'linkStatus' in source)return;add(source);return}
  publish({...current,rows:current.rows.filter(r=>sourceKey(r.source)!==sourceKey(source))})
 }
 function onRemoveRow(id:string){const current=latest.current;if(current.state==='ready')publish({...current,rows:current.rows.filter(r=>r.id!==id),error:null})}
 function onChangeRow(id:string,field:TransitionDraftField,value:string){const current=latest.current;if(current.state==='ready')publish({...current,rows:current.rows.map(r=>r.id===id?{...r,[field]:value}:r),error:null})}
 async function review(){
  const current=latest.current,body=previewInput(current)
  if(!verifiedRef.current||document.hidden||active.current||current.state!=='ready'||!body)return
  const controller=new AbortController(),signal=AbortSignal.any([controller.signal,AbortSignal.timeout(20_000)]);active.current=controller;const token=++generation.current
  publish({...current,state:'previewing',error:null,preview:null,previewInput:null,resolutions:{}})
  try{
   await verifyStageActor(scope,signal)
   const result=await previewTransition(actorId,cardId,body,signal)
   const fresh=await loadVerifiedStageContext(scope,signal)
   if(!isCurrent(controller,token))return
   if(fresh.stageRevision!==body.expectedStageRevision||fresh.currentStageId!==current.context?.currentStageId){publish(blank('error','conflict'));return}
   publish({...current,state:'review',preview:result,previewInput:body,resolutions:{},error:null})
  }catch(error){if(!isCurrent(controller,token))return;if(boundary(error)){authBoundary();return}
   if(error instanceof ApiError&&error.status===409)publish(blank('error','conflict'));else publish({...current,state:'ready',error:error instanceof ApiError&&error.status===422?'invalid':'load'})
  }finally{if(active.current===controller)active.current=null}
 }
 function onResolution(id:string,action:ResolutionAction){const current=latest.current;if(current.state==='review'&&current.preview?.items.some(item=>item.clientRequestId===id&&item.conflicts.length===1)&&(action==='CONTINUE'||action==='FINISH_AND_NEW'))publish({...current,resolutions:{...current.resolutions,[id]:action}})}
 function onBack(){const current=latest.current;if(current.state==='review'&&!active.current)publish({...current,state:'ready',preview:null,previewInput:null,resolutions:{}})}
 async function commit(){
  const current=latest.current
  if(!verifiedRef.current||document.hidden||active.current)return
  const replay=current.state==='uncertain'
  if(replay&&(!current.checked||!pending.current)||!replay&&current.state!=='review')return
  if(!replay){
   const resolutions=resolved(current)
   if(!resolutions||!current.context||!current.preview||!current.previewInput)return
   pending.current={input:{...current.previewInput,clientRequestId:crypto.randomUUID(),previewHash:current.preview.previewHash,resolutions},fromStageId:current.context.currentStageId,protocolVersionId:current.context.protocolVersionId}
  }
  const attempt=pending.current;if(!attempt)return
  const controller=new AbortController();active.current=controller;const token=++generation.current
  publish({...current,state:'committing',checked:false,error:null})
  let phase:'preflight'|'confirm'|'postflight'='preflight'
  try{
   const fresh=await loadVerifiedStageContext(scope,AbortSignal.any([controller.signal,AbortSignal.timeout(15_000)]))
   if(!isCurrent(controller,token))return
   if(!replay&&(fresh.stageRevision!==attempt.input.expectedStageRevision||fresh.currentStageId!==attempt.fromStageId)){pending.current=null;publish(blank('error','conflict'));return}
   phase='confirm'
   const result=await confirmTransition(actorId,cardId,attempt.input,attempt,AbortSignal.any([controller.signal,AbortSignal.timeout(15_000)]))
   phase='postflight'
   const context=await loadVerifiedStageContext(scope,AbortSignal.any([controller.signal,AbortSignal.timeout(15_000)]))
   if(!isCurrent(controller,token))return
   const receipt=result.transition
   if(context.stageRevision<receipt.toRevision||context.stageRevision===receipt.toRevision&&context.currentStageId!==receipt.toStageId)throw new ProtocolError()
   pending.current=null;publish({...blank('success'),context,targetStageId:receipt.toStageId,receipt,receiptActions:{created:result.createdAssignmentIds.length,continued:result.continuedAssignmentIds.length,finished:result.finishedAssignmentIds.length}})
  }catch(error){
   if(!isCurrent(controller,token))return
   if(boundary(error)){authBoundary();return}
   if(!replay&&phase==='preflight'){pending.current=null;publish(blank('error','load'));return}
   if(!replay&&phase==='confirm'&&error instanceof ApiError&&(error.status===409||error.status===422)){pending.current=null;publish(blank('error',error.status===409?'conflict':'invalid'));return}
   publish({...blank('uncertain','uncertain'),targetStageId:attempt.input.targetStageId})
  }finally{if(active.current===controller)active.current=null}
 }
 function onClose(){if(latest.current.state==='committing'||pending.current&&(!latest.current.checked||!!active.current))return;pending.current=null;stop();close()}
 const safe=verified?view:blank('retired')
 return {...safe,catalog,canPreview:safe.state==='ready'&&previewInput(safe)!==null,canConfirm:safe.state==='review'&&resolved(safe)!==null,onTargetChange,onSelectRecommendation,onRemoveRow,onChangeRow,onReloadRecommendations:()=>void loadRecommendations(latest.current.targetStageId),onReview:()=>void review(),onResolution,onBack,onConfirm:()=>void commit(),onCheck:()=>void load(),onRetry:()=>void commit(),onClose}
}
