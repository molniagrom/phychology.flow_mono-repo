import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {ApiError,ProtocolError} from '@/shared/api/http'
import {compatiblePlan} from './seriesProgress'
import {getClientSession} from '@/entities/client-session'
import {getClientOccurrences,getClientOccurrence,type Occurrence,type OccurrenceDetail,type OccurrenceList} from '@/entities/occurrence'

type State={kind:'loading'}|{kind:'error'}|{kind:'retired'}|{kind:'ready';data:OccurrenceList}
const boundary=(error:unknown)=>error instanceof ApiError&&(error.status===401||error.status===403||error.code==='SESSION_CHANGED')
const available=(item:Occurrence)=>item.status==='AVAILABLE'||item.status==='AVAILABLE_EARLY'
export function useClientSeries({actorId,membershipId,assignmentId,total,accessBoundary}:{actorId:string;membershipId:string;assignmentId:string;total:number;accessBoundary:()=>void}){
 const [state,setState]=useState<State>({kind:'loading'}),[epoch,setEpoch]=useState(0),[selected,setSelected]=useState<Occurrence|null>(null)
 const [detail,setDetail]=useState<OccurrenceDetail|null>(null),[detailError,setDetailError]=useState(false)
 const boundaryRef=useRef(accessBoundary),listRequest=useRef<AbortController|null>(null),detailRequest=useRef<AbortController|null>(null),retired=useRef(false)
 useLayoutEffect(()=>{boundaryRef.current=accessBoundary},[accessBoundary])
 async function owned(signal:AbortSignal){const session=await getClientSession(signal);return session?.client.id===actorId&&session.memberships.some(m=>m.id===membershipId)}
 function retire(notify:boolean){
  retired.current=true;listRequest.current?.abort();detailRequest.current?.abort();setState({kind:'retired'});setSelected(null);setDetail(null);setDetailError(false)
  if(notify)boundaryRef.current()
 }
 useEffect(()=>{
  retired.current=false
  const controller=new AbortController();listRequest.current=controller
  void (async()=>{
   try{
    const data=await getClientOccurrences(actorId,membershipId,assignmentId,controller.signal)
    if(!compatiblePlan(total,data))throw new ProtocolError()
    if(controller.signal.aborted)return
    if(!await owned(controller.signal)){if(!controller.signal.aborted)retire(true);return}
    if(!controller.signal.aborted&&!retired.current)setState({kind:'ready',data})
   }catch(error){if(controller.signal.aborted||retired.current)return;if(boundary(error)||error instanceof ApiError&&error.status===404){retire(true);return}setState({kind:'error'})}
  })()
  const focus=()=>retire(true),hide=()=>retire(false)
  const visible=()=>{if(document.visibilityState==='hidden')hide();else focus()}
  const show=(event:PageTransitionEvent)=>{if(event.persisted)focus()}
  window.addEventListener('focus',focus);document.addEventListener('visibilitychange',visible);window.addEventListener('pagehide',hide);window.addEventListener('pageshow',show)
  return()=>{controller.abort();retired.current=true;detailRequest.current?.abort();window.removeEventListener('focus',focus);document.removeEventListener('visibilitychange',visible);window.removeEventListener('pagehide',hide);window.removeEventListener('pageshow',show)}
 // Scope is immutable while this actor/member/assignment panel is mounted.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[actorId,membershipId,assignmentId,total,epoch])
 useEffect(()=>{
  if(!selected)return
  const controller=new AbortController();detailRequest.current=controller
  void (async()=>{
   try{
    const result=await getClientOccurrence(actorId,membershipId,assignmentId,selected.id,controller.signal)
    if(result.slotNo!==selected.slotNo)throw new ProtocolError()
    if(controller.signal.aborted)return
    if(!await owned(controller.signal)){if(!controller.signal.aborted)retire(true);return}
    if(!controller.signal.aborted&&!retired.current)setDetail(result)
   }catch(error){if(controller.signal.aborted||retired.current)return;if(boundary(error)){retire(true);return}setDetailError(true)}
  })()
  return()=>controller.abort()
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[actorId,membershipId,assignmentId,selected])
 function refresh(){detailRequest.current?.abort();setDetail(null);setSelected(null);setDetailError(false);setState({kind:'loading'});setEpoch(n=>n+1)}
 function open(item:Occurrence){
  if(state.kind!=='ready'||retired.current||state.data.nextOccurrenceId!==item.id||!available(item)||!state.data.items.some(i=>i.id===item.id&&i.slotNo===item.slotNo&&available(i)))return
  setDetail(null);setDetailError(false);setSelected(item)
 }
 return {state,selected,detail,detailError,refresh,open,closeOccurrence:refresh}
}
