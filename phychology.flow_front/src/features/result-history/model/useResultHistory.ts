import {useLayoutEffect,useRef,useState,type RefObject} from 'react'
import {flushSync} from 'react-dom'
import {ApiError} from '@/shared/api/http'
import {historyLastPage,type ResultHistoryScope,type ResultHistoryPage} from '@/entities/result-history'
import {loadVerifiedHistory} from './historyAccess'
type State={kind:'loading'|'error'|'retired'|'paused'}|{kind:'ready';data:ResultHistoryPage}
export function useResultHistory(scope:ResultHistoryScope,verified:boolean,accessBoundary:()=>void,pickerLease?:RefObject<boolean>){
 const [state,setState]=useState<State>({kind:'loading'}),[page,setPage]=useState(1),[epoch,setEpoch]=useState(0)
 const boundary=useRef(accessBoundary),retired=useRef(false),active=useRef<AbortController|null>(null)
 const actorId=scope.actorId,role=scope.role,entityId=scope.role==='CLIENT'?scope.membershipId:scope.cardId
 useLayoutEffect(()=>{boundary.current=accessBoundary},[accessBoundary])
 useLayoutEffect(()=>{
  const controller=new AbortController();active.current=controller
  function retire(notify:boolean){
   retired.current=true;controller.abort()
   flushSync(()=>setState({kind:'retired'}))
   if(notify)boundary.current()
  }
  const focus=()=>{if(pickerLease?.current&&role==='PSYCHOLOGIST'){controller.abort();flushSync(()=>setState({kind:'paused'}));return}retire(true)},hide=()=>retire(false)
  const visibility=()=>{if(document.hidden)hide();else retire(true)}
  const show=(event:PageTransitionEvent)=>{if(event.persisted)retire(true)}
  window.addEventListener('focus',focus);window.addEventListener('pagehide',hide);window.addEventListener('pageshow',show);document.addEventListener('visibilitychange',visibility)
  if(!verified||retired.current||document.hidden){controller.abort()}
  else void (async()=>{
   try{
    const exact:ResultHistoryScope=role==='CLIENT'?{role,actorId,membershipId:entityId}:{role,actorId,cardId:entityId}
    const data=await loadVerifiedHistory(exact,page,controller.signal)
    if(!controller.signal.aborted&&!retired.current&&!document.hidden){
     const last=historyLastPage(data.total,data.limit)
     // Count is already role-filtered by the server. Never render a stale out-of-range page.
     if(page>last){setState({kind:'loading'});setPage(last);return}
     setState({kind:'ready',data})
    }
   }catch(error){
    if(controller.signal.aborted||retired.current)return
    if(error instanceof ApiError&&(error.status===401||error.status===403||error.code==='SESSION_CHANGED')){
     retired.current=true;setState({kind:'retired'});boundary.current();return
    }
    setState({kind:'error'})
   }
  })()
  return ()=>{controller.abort();window.removeEventListener('focus',focus);window.removeEventListener('pagehide',hide);window.removeEventListener('pageshow',show);document.removeEventListener('visibilitychange',visibility)}
 },[role,actorId,entityId,page,epoch,verified,pickerLease])
 function change(next:number){if(retired.current||!verified||document.hidden)return;setState({kind:'loading'});setPage(next)}
 function retry(){if(retired.current||!verified||document.hidden)return;setState({kind:'loading'});setEpoch(e=>e+1)}
 function suspend(){if(retired.current||!verified||document.hidden)return;active.current?.abort();setState({kind:'paused'})}
 return {suspend,state:verified?state:{kind:'retired'} as State,page,change,retry}
}