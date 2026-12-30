import {useLayoutEffect,useRef,useState} from 'react'
import {flushSync} from 'react-dom'
import {ApiError} from '@/shared/api/http'
import {getSession} from '@/entities/session'
import type {OccurrenceRef} from '@/entities/occurrence'
import {getPsychSubmittedAttempt,type PsychSubmittedAttempt} from '@/entities/client-attempt'

type State={kind:'loading'}|{kind:'error'}|{kind:'retired'}|{kind:'ready';attempt:PsychSubmittedAttempt|null}
export function usePsychSubmittedAttempt({actorId,cardId,assignmentId,occurrence,accessBoundary}:{actorId:string;cardId:string;assignmentId:string;occurrence?:OccurrenceRef;accessBoundary:()=>void}){
 const [state,setState]=useState<State>({kind:'loading'}),[epoch,setEpoch]=useState(0)
 const boundaryRef=useRef(accessBoundary)
 useLayoutEffect(()=>{boundaryRef.current=accessBoundary},[accessBoundary])
 const occurrenceId=occurrence?.occurrenceId,slotNo=occurrence?.slotNo
 useLayoutEffect(()=>{
  const controller=new AbortController()
  const retire=(notify:boolean)=>{controller.abort();setState({kind:'retired'});if(notify)boundaryRef.current()}
  const focus=()=>flushSync(()=>retire(true)),hide=()=>flushSync(()=>retire(false))
  const visible=()=>{if(document.visibilityState==='hidden')hide();else focus()}
  const show=(event:PageTransitionEvent)=>{if(event.persisted)focus()}
  window.addEventListener('focus',focus);document.addEventListener('visibilitychange',visible);window.addEventListener('pagehide',hide);window.addEventListener('pageshow',show)
  void (async()=>{
   try{
    const slot=occurrenceId!==undefined&&slotNo!==undefined?{occurrenceId,slotNo}:undefined
    const attempt=await getPsychSubmittedAttempt(actorId,cardId,assignmentId,controller.signal,slot)
    if(controller.signal.aborted)return
    const session=await getSession(controller.signal)
    if(controller.signal.aborted)return
    if(!session||session.id!==actorId||document.visibilityState!=='visible'){retire(true);return}
    setState({kind:'ready',attempt})
   }catch(error){
    if(controller.signal.aborted)return
    if(error instanceof ApiError&&(error.status===401||error.status===403||error.code==='SESSION_CHANGED')){retire(true);return}
    setState({kind:'error'})
   }
  })()
  return()=>{controller.abort();window.removeEventListener('focus',focus);document.removeEventListener('visibilitychange',visible);window.removeEventListener('pagehide',hide);window.removeEventListener('pageshow',show)}
 },[actorId,cardId,assignmentId,occurrenceId,slotNo,epoch])
 function refresh(){setState({kind:'loading'});setEpoch(n=>n+1)}
 return {state,refresh}
}
