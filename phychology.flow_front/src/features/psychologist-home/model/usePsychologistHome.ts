import {useLayoutEffect,useRef,useState} from 'react'
import {flushSync} from 'react-dom'
import {useQueryClient} from '@tanstack/react-query'
import {SESSION_KEY,getSession} from '@/entities/session'
import type {PsychologistHome} from '@/entities/psychologist-home'
import {ApiError} from '@/shared/api/http'
import {loadVerifiedHome} from './homeAccess'
type HomeState={kind:'loading'|'error'|'retired'}|{kind:'ready';data:PsychologistHome}
export function usePsychologistHome(actorId:string,verified:boolean){
 const query=useQueryClient()
 const [state,setState]=useState<HomeState>({kind:'loading'}),[epoch,setEpoch]=useState(0)
 const active=useRef<AbortController|null>(null)
 useLayoutEffect(()=>{
  const controller=new AbortController();active.current=controller
  function retire(reload:boolean){
   controller.abort()
   flushSync(()=>{setState({kind:reload?'loading':'retired'});if(reload)setEpoch(n=>n+1)})
  }
  const focus=()=>retire(!document.hidden),hide=()=>retire(false)
  const visibility=()=>{if(document.hidden)hide();else focus()}
  const show=(event:PageTransitionEvent)=>{if(event.persisted)focus()}
  window.addEventListener('focus',focus);window.addEventListener('pagehide',hide);window.addEventListener('pageshow',show);document.addEventListener('visibilitychange',visibility)
  if(!verified||document.hidden)controller.abort()
  else void loadVerifiedHome(actorId,controller.signal).then(data=>{
   if(!controller.signal.aborted&&!document.hidden)setState({kind:'ready',data})
  }).catch(error=>{
   if(controller.signal.aborted)return
   if(error instanceof ApiError&&(error.status===401||error.status===403||error.code==='SESSION_CHANGED')){
    setState({kind:'retired'})
    if(error.status===401||error.code==='SESSION_CHANGED')void getSession(controller.signal).then(session=>{if(!controller.signal.aborted&&session?.id!==actorId)void query.invalidateQueries({queryKey:SESSION_KEY})}).catch(()=>{/* remain hidden; user may retry */})
    return
   }
   setState({kind:'error'})
  })
  return()=>{controller.abort();window.removeEventListener('focus',focus);window.removeEventListener('pagehide',hide);window.removeEventListener('pageshow',show);document.removeEventListener('visibilitychange',visibility)}
 },[actorId,verified,epoch,query])
 function retry(){if(!verified||document.hidden)return;active.current?.abort();setState({kind:'loading'});setEpoch(n=>n+1)}
 return {state:verified?state:{kind:'retired'} as HomeState,retry}
}