import {useLayoutEffect,useRef,useState} from 'react'
import {flushSync} from 'react-dom'
import {ApiError} from '@/shared/api/http'
import type {ResultHistoryScope,ResultTrend,TrendSelection} from '@/entities/result-history'
import {loadVerifiedTrend} from './historyAccess'
type State={kind:'loading'|'error'|'unavailable'|'retired'}|{kind:'ready';data:ResultTrend}
export function useResultTrend(scope:ResultHistoryScope,selection:TrendSelection,accessBoundary:()=>void){
 const [state,setState]=useState<State>({kind:'loading'}),[epoch,setEpoch]=useState(0)
 const boundary=useRef(accessBoundary),retired=useRef(false)
 useLayoutEffect(()=>{boundary.current=accessBoundary},[accessBoundary])
 const actorId=scope.actorId,role=scope.role,entityId=scope.role==='CLIENT'?scope.membershipId:scope.cardId
 const {versionId,scaleId,scaleNumber,title,versionNumber,aggregation,label}=selection
 useLayoutEffect(()=>{
  const controller=new AbortController()
  function retire(){
   retired.current=true;controller.abort();flushSync(()=>setState({kind:'retired'}))
  }
  const show=(event:PageTransitionEvent)=>{if(event.persisted)retire()}
  window.addEventListener('focus',retire);window.addEventListener('pagehide',retire);window.addEventListener('pageshow',show);document.addEventListener('visibilitychange',retire)
  if(!retired.current&&!document.hidden)void (async()=>{
   try{
    const exact:ResultHistoryScope=role==='CLIENT'?{role,actorId,membershipId:entityId}:{role,actorId,cardId:entityId}
    const data=await loadVerifiedTrend(exact,{versionId,scaleId,scaleNumber,title,versionNumber,aggregation,label},controller.signal)
    if(!controller.signal.aborted&&!retired.current&&!document.hidden)setState({kind:'ready',data})
   }catch(error){
    if(controller.signal.aborted||retired.current)return
    if(error instanceof ApiError&&(error.status===401||error.status===403||error.code==='SESSION_CHANGED')){
     retired.current=true;setState({kind:'retired'});boundary.current();return
    }
    setState({kind:error instanceof ApiError&&error.status===404?'unavailable':'error'})
   }
  })()
  return ()=>{controller.abort();window.removeEventListener('focus',retire);window.removeEventListener('pagehide',retire);window.removeEventListener('pageshow',show);document.removeEventListener('visibilitychange',retire)}
 },[role,actorId,entityId,versionId,scaleId,scaleNumber,title,versionNumber,aggregation,label,epoch])
 function retry(){if(retired.current||document.hidden)return;setState({kind:'loading'});setEpoch(e=>e+1)}
 return {state,retry}
}