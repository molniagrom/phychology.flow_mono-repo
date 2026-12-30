import {useLayoutEffect,useRef,useState} from 'react'
import {flushSync} from 'react-dom'
import {ApiError} from '@/shared/api/http'
import type {AttemptResult} from '@/entities/client-attempt'
import {loadVerifiedResult,type ResultScope} from './resultAccess'

type State =
  | {kind:'closed'|'loading'|'releasing'|'error'|'uncertain'|'retired'}
  | {kind:'ready'|'confirm'; result:AttemptResult}

export function useAttemptResult(scope:ResultScope, accessBoundary:()=>void){
  const [state,setState] = useState<State>({kind:'closed'})
  const active = useRef<AbortController|null>(null)
  const retired = useRef(false)
  const open = state.kind!=='closed' && state.kind!=='retired'
  useLayoutEffect(()=>{
    if(!open)return
    function retire(){
      retired.current=true
      active.current?.abort()
      // Erase the DOM before the browser can take a back-forward cache snapshot.
      flushSync(()=>setState({kind:'retired'}))
    }
    const show=(event:PageTransitionEvent)=>{if(event.persisted)retire()}
    window.addEventListener('focus',retire)
    window.addEventListener('pagehide',retire)
    window.addEventListener('pageshow',show)
    document.addEventListener('visibilitychange',retire)
    return ()=>{
      active.current?.abort()
      window.removeEventListener('focus',retire)
      window.removeEventListener('pagehide',retire)
      window.removeEventListener('pageshow',show)
      document.removeEventListener('visibilitychange',retire)
    }
  },[open])
  function close(){
    active.current?.abort()
    active.current=null
    setState({kind:'closed'})
  }
  const result = 'result' in state ? state.result : null
  const canRelease = scope.role==='PSYCHOLOGIST' && scope.visibility==='AFTER_REVIEW' &&
    result?.status==='SCORED' && 'released' in result && !result.released
  async function load(release:boolean){
    if(retired.current||active.current||document.visibilityState!=='visible')return
    if(release&&(!canRelease||state.kind!=='confirm'))return
    const controller = new AbortController()
    active.current=controller
    const current=()=>active.current===controller&&!controller.signal.aborted&&!retired.current&&document.visibilityState==='visible'
    setState({kind:release?'releasing':'loading'})
    try{
      const data = await loadVerifiedResult(scope,controller.signal,release)
      if(current())setState({kind:'ready',result:data})
    }catch(error){
      if(!current())return
      if(error instanceof ApiError&&(error.status===401||error.status===403||error.code==='SESSION_CHANGED')){
        retired.current=true
        setState({kind:'retired'})
        accessBoundary()
        return
      }
      setState({kind:release?'uncertain':'error'})
    }finally{
      if(active.current===controller)active.current=null
    }
  }
  return {
    kind:state.kind, result, canRelease, close, read:()=>void load(false), release:()=>void load(true),
    confirm:()=>{if(result&&canRelease)setState({kind:'confirm',result})},
    cancel:()=>{if(result)setState({kind:'ready',result})},
  }
}
