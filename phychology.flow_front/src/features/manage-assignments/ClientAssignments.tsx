import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {ApiError} from '@/shared/api/http'
import {getClientSession} from '@/entities/client-session'
import {getClientAssignments,getClientAssignment,ASSIGNMENT_LIMIT,type ClientAssignment,type ClientAssignmentDetail} from '@/entities/assignment'
import type {Language} from '@/shared/i18n'
import {assignmentsCopy} from './copy'
import {Availability,Pagination,ScheduleMeta} from './components'
import './assignments.css'
type Data=Awaited<ReturnType<typeof getClientAssignments>>
type State={kind:'loading'}|{kind:'error'}|{kind:'ready';data:Data}
function boundary(error:unknown){return error instanceof ApiError&&(error.status===401||error.status===403||error.code==='SESSION_CHANGED')}
async function currentMember(actorId:string,membershipId:string,signal:AbortSignal){
 const session=await getClientSession(signal)
 return session?.client.id===actorId&&session.memberships.some(m=>m.id===membershipId)
}
export function ClientAssignments({actorId,membershipId,language,close,accessBoundary}:{actorId:string;membershipId:string;language:Language;close:()=>void;accessBoundary:()=>void}){
 const copy=assignmentsCopy[language],heading=useRef<HTMLHeadingElement>(null),detailHeading=useRef<HTMLHeadingElement>(null)
 const [page,setPage]=useState(1),[epoch,setEpoch]=useState(0),[state,setState]=useState<State>({kind:'loading'})
 const [selected,setSelected]=useState<ClientAssignment|null>(null),[detail,setDetail]=useState<ClientAssignmentDetail|null>(null),[detailError,setDetailError]=useState('')
 const boundaryRef=useRef(accessBoundary)
 useLayoutEffect(()=>{boundaryRef.current=accessBoundary},[accessBoundary])
 useLayoutEffect(()=>{heading.current?.focus()},[])
 useLayoutEffect(()=>{if(detail)detailHeading.current?.focus()},[detail])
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
  if(!selected)return
  const controller=new AbortController()
  void (async()=>{
   try{
    const result=await getClientAssignment(actorId,membershipId,selected.id,controller.signal)
    if(!await currentMember(actorId,membershipId,controller.signal)){if(!controller.signal.aborted)boundaryRef.current();return}
    if(!controller.signal.aborted)setDetail(result)
   }catch(error){
    if(controller.signal.aborted)return
    if(boundary(error)){boundaryRef.current();return}
    setDetailError(error instanceof ApiError&&error.code==='ASSIGNMENT_NOT_OPEN'?copy.detailNotOpen:copy.detailError)
   }
  })()
  return()=>controller.abort()
 },[selected,actorId,membershipId,copy])
 function clearDetail(){setSelected(null);setDetail(null);setDetailError('')}
 function change(page:number){clearDetail();setState({kind:'loading'});setPage(page)}
 function refresh(){clearDetail();setState({kind:'loading'});setEpoch(n=>n+1)}
 function open(item:ClientAssignment){clearDetail();setSelected(item)}
 function closeDetail(){clearDetail();heading.current?.focus()}
 return <section className="assignments-workspace">
  <div className="assignments-heading"><h2 tabIndex={-1} ref={heading}>{copy.title}</h2><button type="button" className="button button-outline" onClick={close}>{copy.close}</button></div>
  <p className="assignments-muted">{copy.clientIntro}</p>
  {state.kind==='loading'&&<p role="status" className="assignments-status">{copy.loading}</p>}
  {state.kind==='error'&&<p role="alert" className="assignments-error">{copy.error} <button type="button" className="button button-outline" onClick={refresh}>{copy.retry}</button></p>}
  {state.kind==='ready'&&<>
   {!state.data.items.length?<p>{copy.empty}</p>:<ul className="assignments-list">{state.data.items.map(item=><li className="assignments-item" key={item.id}>
    <div className="assignments-heading"><h3>{item.source.title}</h3><Availability schedule={item.schedule} copy={copy}/></div>
    <p className="assignments-muted">{item.source.kind==='BUILT_IN'?copy.builtIn+' · '+copy.version+' '+item.source.versionNumber:copy.external}</p><ScheduleMeta schedule={item.schedule} copy={copy}/>
    {item.schedule.availability!=='NOT_YET_OPEN'&&<button type="button" className="button button-outline" disabled={!!selected} onClick={()=>open(item)}>{copy.details}</button>}
   </li>)}</ul>}
   {selected&&<section className="assignments-detail">
    <div className="assignments-heading"><h3 ref={detailHeading} tabIndex={-1}>{detail?.content.title??copy.details}</h3><button type="button" className="button button-outline" onClick={closeDetail}>{copy.closeDetail}</button></div>
    {detailError?<p role="alert" className="assignments-error">{detailError} <button type="button" className="button button-outline" onClick={refresh}>{copy.refresh}</button></p>:
     !detail?<p role="status" className="assignments-status">{copy.loading}</p>:<>
      <p className="assignments-muted">{copy.viewOnly}</p>
      {detail.content.kind==='BUILT_IN'?<>
       {detail.content.instructions&&<><h4>{copy.instructions}</h4><p>{detail.content.instructions}</p></>}
       <h4>{copy.questions}</h4><ol className="assignments-list">{detail.content.questions.map(q=><li key={q.id} className="assignments-question"><strong>{q.prompt}</strong><p>{q.type==='TEXT'?copy.text:q.type==='NUMBER'?copy.number:copy.singleChoice}{q.required?' · '+copy.required:''}</p>
        {q.type==='SINGLE_CHOICE'&&<ul className="assignments-choice">{q.options.map((option,i)=><li key={i}>{option}</li>)}</ul>}
        {q.type==='NUMBER'&&(q.min!==null||q.max!==null)&&<p>{q.min!==null?copy.min+': '+q.min:''}{q.min!==null&&q.max!==null?' · ':''}{q.max!==null?copy.max+': '+q.max:''}</p>}
       </li>)}</ol>
      </>:<><p className="assignments-warning">{copy.externalWarning}</p><a className="button button-outline" href={detail.content.url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">{copy.externalOpen}</a></>}
     </>}
   </section>}
   <Pagination page={page} total={state.data.total} limit={ASSIGNMENT_LIMIT} copy={copy} disabled={!!selected} change={change}/>
   <button type="button" className="button button-outline" onClick={refresh}>{copy.refresh}</button>
  </>}
 </section>
}
