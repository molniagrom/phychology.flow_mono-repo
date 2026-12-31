import {useLayoutEffect,useRef,useState} from 'react'
import {useQueryClient} from '@tanstack/react-query'
import {SESSION_KEY,PSYCHOLOGIST_LOGOUT_KEY,type SessionUser} from '@/entities/session'
import {ApiError} from '@/shared/api/http'
import {
  continuationSource,type PsychAssignment,type ContinuationConfirmation,type ContinuationPreview,
} from '@/entities/assignment'
import {emptyFields,continuationDraft,verifiedContinuation,type ContinuationKind,type ContinuationFields} from './continuation'

export type ContinuationProps={
  actorId:string;assignment:PsychAssignment;disabled:boolean;accessBoundary:()=>void
  onLock:(locked:boolean)=>void;onDone:(action:ContinuationKind|'RELOAD')=>void
}
type Review={preview:ContinuationPreview;payload:ContinuationConfirmation}
type Issue='error'|'invalid'|'conflict'|'uncertain'

export function useContinuation({actorId,assignment,disabled,accessBoundary,onLock,onDone}:ContinuationProps){
  const source=continuationSource(assignment)
  const query=useQueryClient()
  const [kind,setKind]=useState<ContinuationKind|null>(null)
  const [fields,setFields]=useState(emptyFields)
  const [review,setReview]=useState<Review|null>(null)
  const [issue,setIssue]=useState<Issue|null>(null)
  const [busy,setBusy]=useState(false)
  const active=useRef<AbortController|null>(null)
  const retired=useRef(false)
  const editing=kind!==null
  useLayoutEffect(()=>{
    if(!editing)return
    retired.current=false
    function retire(){
      retired.current=true
      active.current?.abort()
      active.current=null
    }
    // The containing workspace discards this keyed editor when rechecking the session.
    const show=(event:PageTransitionEvent)=>{if(event.persisted)retire()}
    window.addEventListener('pagehide',retire)
    window.addEventListener('focus',retire)
    window.addEventListener('pageshow',show)
    document.addEventListener('visibilitychange',retire)
    return ()=>{
      retire()
      window.removeEventListener('pagehide',retire)
      window.removeEventListener('focus',retire)
      window.removeEventListener('pageshow',show)
      document.removeEventListener('visibilitychange',retire)
    }
  },[editing])
  function canAct(){
    return !disabled&&!document.hidden&&query.getQueryState(SESSION_KEY)?.fetchStatus==='idle'&&
      query.getQueryData<SessionUser|null>(SESSION_KEY)?.id===actorId&&
      !query.isMutating({mutationKey:PSYCHOLOGIST_LOGOUT_KEY,exact:true})
  }
  const remaining=source?60-source.schedule.total:0
  function start(action:ContinuationKind){
    if(!source||editing||!canAct()||action==='EXTEND'&&!remaining)return
    setFields(emptyFields);setReview(null);setIssue(null);setKind(action);onLock(true)
  }
  function change(name:keyof ContinuationFields,value:string){
    if(!editing||review||busy||issue==='conflict')return
    setFields(prev=>({...prev,[name]:value,...(name==='mode'?{missedPolicy:''}:{})}))
    setIssue(null)
  }
  function edit(){
    if(active.current||issue==='uncertain'||issue==='conflict')return
    setReview(null);setIssue(null)
  }
  function close(){
    if(active.current)return
    setKind(null);setReview(null);setIssue(null);onLock(false)
    if(issue==='uncertain'||issue==='conflict')onDone('RELOAD')
  }
  async function submit(){
    if(!kind||!source||active.current||retired.current||!canAct()||issue==='conflict')return
    const input=review?.payload??continuationDraft(kind,source.schedule.total,source.templateKind,fields)
    if(!input){setIssue('invalid');return}
    const controller=new AbortController()
    active.current=controller
    const current=()=>!retired.current&&active.current===controller&&!controller.signal.aborted
    setBusy(true);setIssue(null)
    try{
      const response=await verifiedContinuation({actorId,cardId:assignment.cardId,assignmentId:assignment.id},input,controller.signal)
      if(!current())return
      if(!canAct()){accessBoundary();return}
      if('previewHash' in response){
        const payload={...input,clientRequestId:crypto.randomUUID(),previewHash:response.previewHash}
        setReview({preview:response,payload})
      }else{
        setReview(null);setKind(null);onLock(false);onDone(response.kind)
      }
    }catch(error){
      if(!current())return
      if(!canAct()||error instanceof ApiError&&([401,403,423].includes(error.status)||error.code==='SESSION_CHANGED')){
        accessBoundary();return
      }
      if(error instanceof ApiError&&(error.status===409||error.status===404)){setIssue('conflict');return}
      if(review&&(issue==='uncertain'||!(error instanceof ApiError)||error.status>=500)){setIssue('uncertain');return}
      if(error instanceof ApiError&&(error.status===400||error.status===422)){setReview(null);setIssue('invalid');return}
      setIssue('error')
    }finally{
      if(current()){active.current=null;setBusy(false)}
    }
  }
  const schedule=review?.payload.kind==='NEW'?review.payload.schedule:source?.schedule
  const visibility=review?.payload.kind==='NEW'?review.payload.resultVisibility:source?.visibility
  const completed=kind==='EXTEND'?source?.schedule.total??0:0
  return {source,kind,fields,review,issue,busy,remaining,schedule,visibility,completed,start,change,edit,close,submit}
}
