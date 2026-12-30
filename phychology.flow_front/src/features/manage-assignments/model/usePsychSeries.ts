import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {ApiError,ProtocolError} from '@/shared/api/http'
import {getSession} from '@/entities/session'
import {getPsychOccurrences,type Occurrence,type OccurrenceList} from '@/entities/occurrence'

type State={kind:'loading'}|{kind:'error'}|{kind:'retired'}|{kind:'ready';data:OccurrenceList}
export function usePsychSeries({actorId,cardId,assignmentId,total,accessBoundary}:{actorId:string;cardId:string;assignmentId:string;total:number;accessBoundary:()=>void}){
 const [state,setState]=useState<State>({kind:'loading'}),[epoch,setEpoch]=useState(0),[selected,setSelected]=useState<Occurrence|null>(null)
 const boundaryRef=useRef(accessBoundary),retired=useRef(false)
 useLayoutEffect(()=>{boundaryRef.current=accessBoundary},[accessBoundary])
 useEffect(()=>{
  retired.current=false
  const controller=new AbortController()
  const retire=(notify:boolean)=>{controller.abort();retired.current=true;setState({kind:'retired'});setSelected(null);if(notify)boundaryRef.current()}
  const focus=()=>retire(true),hide=()=>retire(false)
  const visible=()=>{if(document.visibilityState==='hidden')hide();else focus()}
  const show=(event:PageTransitionEvent)=>{if(event.persisted)focus()}
  window.addEventListener('focus',focus);document.addEventListener('visibilitychange',visible);window.addEventListener('pagehide',hide);window.addEventListener('pageshow',show)
  void (async()=>{
   try{
    const data=await getPsychOccurrences(actorId,cardId,assignmentId,controller.signal)
    if(data.total!==total)throw new ProtocolError()
    if(controller.signal.aborted)return
    const session=await getSession(controller.signal)
    if(controller.signal.aborted)return
    if(!session||session.id!==actorId){retire(true);return}
    setState({kind:'ready',data})
   }catch(error){if(controller.signal.aborted)return;if(error instanceof ApiError&&(error.status===401||error.status===403||error.status===404||error.code==='SESSION_CHANGED')){retire(true);return}setState({kind:'error'})}
  })()
  return()=>{controller.abort();retired.current=true;window.removeEventListener('focus',focus);document.removeEventListener('visibilitychange',visible);window.removeEventListener('pagehide',hide);window.removeEventListener('pageshow',show)}
 },[actorId,cardId,assignmentId,total,epoch])
 function refresh(){setSelected(null);setState({kind:'loading'});setEpoch(n=>n+1)}
 function openSubmitted(item:Occurrence){if(state.kind==='ready'&&!retired.current&&state.data.items.some(i=>i.id===item.id&&i.slotNo===item.slotNo&&i.status==='SUBMITTED'))setSelected(item)}
 function closeSubmitted(){setSelected(null)}
 return {state,selected,refresh,openSubmitted,closeSubmitted}
}
