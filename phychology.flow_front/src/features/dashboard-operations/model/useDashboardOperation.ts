import {useCallback,useLayoutEffect,useRef,useState} from 'react'
import {flushSync} from 'react-dom'
import {useQueryClient} from '@tanstack/react-query'
import {SESSION_KEY,getSession} from '@/entities/session'
import {ApiError} from '@/shared/api/http'
import {dashboardAssignmentLastPage,type DashboardAssignmentPage} from '@/entities/psychologist-home'
import {loadVerifiedDashboardAssignments,loadVerifiedDashboardAnalytics} from './operationAccess'
type State<T>={kind:'loading'|'error'|'retired'}|{kind:'ready';data:T}
type Reader<T>=(actorId:string,page:number,signal:AbortSignal)=>Promise<T>
function useDashboardOperation<T>(actorId:string,verified:boolean,page:number,reader:Reader<T>,accept?:(data:T,page:number)=>boolean){
 const query=useQueryClient(),key=actorId+':'+page
 const [snapshot,setSnapshot]=useState<{key:string;state:State<T>}>({key,state:{kind:'loading'}}),[epoch,setEpoch]=useState(0)
 const active=useRef<AbortController|null>(null)
 useLayoutEffect(()=>{
  const controller=new AbortController();active.current=controller
  const publish=(state:State<T>)=>setSnapshot({key,state})
  function retire(reload:boolean){
   controller.abort()
   flushSync(()=>{publish({kind:reload?'loading':'retired'});if(reload)setEpoch(n=>n+1)})
  }
  const focus=()=>retire(!document.hidden),hide=()=>retire(false)
  const visibility=()=>{if(document.hidden)hide();else focus()}
  const show=(event:PageTransitionEvent)=>{if(event.persisted)focus()}
  window.addEventListener('focus',focus);window.addEventListener('pagehide',hide);window.addEventListener('pageshow',show);document.addEventListener('visibilitychange',visibility)
  if(!verified||document.hidden)controller.abort()
  else void reader(actorId,page,controller.signal).then(data=>{
   if(!controller.signal.aborted&&!document.hidden&&(!accept||accept(data,page)))publish({kind:'ready',data})
  }).catch(error=>{
   if(controller.signal.aborted)return
   if(error instanceof ApiError&&(error.status===401||error.status===403||error.code==='SESSION_CHANGED')){
    publish({kind:'retired'})
    if(error.status===401||error.code==='SESSION_CHANGED')void getSession(controller.signal).then(session=>{if(!controller.signal.aborted&&session?.id!==actorId)void query.invalidateQueries({queryKey:SESSION_KEY})}).catch(()=>{/* fail closed */})
    return
   }
   publish({kind:'error'})
  })
  return()=>{controller.abort();window.removeEventListener('focus',focus);window.removeEventListener('pagehide',hide);window.removeEventListener('pageshow',show);document.removeEventListener('visibilitychange',visibility)}
 },[actorId,verified,page,key,reader,accept,epoch,query])
 function retireForChange(){active.current?.abort();setSnapshot({key,state:{kind:'loading'}})}
 function retry(){if(!verified||document.hidden)return;retireForChange();setEpoch(n=>n+1)}
 const state:State<T>=!verified?{kind:'retired'}:snapshot.key===key?snapshot.state:{kind:'loading'}
 return {state,retry,retireForChange}
}
export function useDashboardAssignments(actorId:string,verified:boolean){
 const [page,setPage]=useState(1)
 const accept=useCallback((data:DashboardAssignmentPage,requested:number)=>{
  const last=dashboardAssignmentLastPage(data.total,data.limit)
  if(requested>last){setPage(last);return false}
  return true
 },[])
 const model=useDashboardOperation(actorId,verified,page,loadVerifiedDashboardAssignments,accept)
 function change(next:number){if(!verified||document.hidden||model.state.kind!=='ready'||next===page||next<1||next>dashboardAssignmentLastPage(model.state.data.total,model.state.data.limit))return;model.retireForChange();setPage(next)}
 return {...model,page,change}
}
export function useDashboardAnalytics(actorId:string,verified:boolean){
 return useDashboardOperation(actorId,verified,1,loadVerifiedDashboardAnalytics)
}