import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {ApiError} from '@/shared/api/http'
import {getClientSession} from '@/entities/client-session'
import {getClientAssignments,getClientAssignment,type ClientAssignment,type ClientAssignmentDetail} from '@/entities/assignment'
import type {Language} from '@/shared/i18n'

type Data=Awaited<ReturnType<typeof getClientAssignments>>
type State={kind:'loading'}|{kind:'error'}|{kind:'ready';data:Data}
function boundary(error:unknown){return error instanceof ApiError&&(error.status===401||error.status===403||error.code==='SESSION_CHANGED')}
async function currentMember(actorId:string,membershipId:string,signal:AbortSignal){
 const session=await getClientSession(signal)
 return session?.client.id===actorId&&session.memberships.some(m=>m.id===membershipId)
}

export function useClientAssignments({actorId,membershipId,language,accessBoundary}:{actorId:string;membershipId:string;language:Language;accessBoundary:()=>void}){
 const [page,setPage]=useState(1),[epoch,setEpoch]=useState(0),[state,setState]=useState<State>({kind:'loading'})
 const [selected,setSelected]=useState<ClientAssignment|null>(null),[detail,setDetail]=useState<ClientAssignmentDetail|null>(null),[detailError,setDetailError]=useState<'not-open'|'failed'|null>(null)
 const boundaryRef=useRef(accessBoundary)
 useLayoutEffect(()=>{boundaryRef.current=accessBoundary},[accessBoundary])
 useEffect(()=>{
  const controller=new AbortController()
  void (async()=>{
   try{
    const result=await getClientAssignments(actorId,membershipId,page,controller.signal)
    if(!await currentMember(actorId,membershipId,controller.signal)){if(!controller.signal.aborted)boundaryRef.current();return}
    if(!controller.signal.aborted)setState({kind:'ready',data:result})
   }catch(error){
    if(controller.signal.aborted)return
    if(boundary(error)||error instanceof ApiError&&error.status===404){boundaryRef.current();return}
    setState({kind:'error'})
   }
  })()
  return()=>controller.abort()
 },[actorId,membershipId,page,epoch])
 useEffect(()=>{
  if(!selected||selected.schedule.mode!=='single')return
  const controller=new AbortController()
  void (async()=>{
   try{
    const result=await getClientAssignment(actorId,membershipId,selected.id,controller.signal)
    if(!await currentMember(actorId,membershipId,controller.signal)){if(!controller.signal.aborted)boundaryRef.current();return}
    if(!controller.signal.aborted)setDetail(result)
   }catch(error){
    if(controller.signal.aborted)return
    if(boundary(error)){boundaryRef.current();return}
    setDetailError(error instanceof ApiError&&(error.code==='ASSIGNMENT_NOT_OPEN'||error.code==='ASSIGNMENT_FINISHED')?'not-open':'failed')
   }
  })()
  return()=>controller.abort()
 },[selected,actorId,membershipId,language])
 function clearDetail(){setSelected(null);setDetail(null);setDetailError(null)}
 function change(page:number){clearDetail();setState({kind:'loading'});setPage(page)}
 function refresh(){clearDetail();setState({kind:'loading'});setEpoch(n=>n+1)}
 function open(item:ClientAssignment){if(item.schedule.mode==='single'&&item.schedule.availability==='CLOSED'&&item.schedule.submittedAt===null&&!(item.source.kind==='EXTERNAL'&&item.source.externalCompleted))return;clearDetail();setSelected(item)}
 function closeDetail(){clearDetail()}
 return {page,state,selected,detail,detailError,change,refresh,open,closeDetail}
}