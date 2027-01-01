import {useLayoutEffect,useRef} from 'react'
import {AttemptResult,ClientAttempt} from '@/features/client-attempt'
import type {Language} from '@/shared/i18n'
import {assignmentsCopy} from './copy'
import {clientAssignmentsCopy} from './clientAssignmentsCopy'
import {useClientSeries} from './model/useClientSeries'
export function ClientSeries({actorId,membershipId,assignmentId,language,close,accessBoundary}:{actorId:string;membershipId:string;assignmentId:string;language:Language;close:()=>void;accessBoundary:()=>void}){
 const copy=assignmentsCopy[language],neutral=clientAssignmentsCopy[language],heading=useRef<HTMLHeadingElement>(null)
 const {state,selected,detail,detailError,refresh,open,closeOccurrence}=useClientSeries({actorId,membershipId,assignmentId,accessBoundary})
 useLayoutEffect(()=>{heading.current?.focus()},[])
 function exitOccurrence(){closeOccurrence();heading.current?.focus()}
 const data=state.kind==='ready'?state.data:null
 const current=data?.items.find(i=>i.id===data.nextOccurrenceId&&i.status!=='SUBMITTED')
 const receipts=data?.items.filter(i=>i.status==='SUBMITTED')??[]
 return <section className="assignments-series">
  <div className="assignments-heading"><h3 ref={heading} tabIndex={-1}>{copy.series}</h3><button type="button" className="button button-outline" disabled={!!detail} onClick={close}>{copy.seriesClose}</button></div>
  {state.kind==='loading'&&<p role="status" className="assignments-status">{copy.loading}</p>}
  {state.kind==='retired'&&<p role="status" className="assignments-status">{copy.auth}</p>}
  {state.kind==='error'&&<p role="alert" className="assignments-error">{copy.seriesError} <button className="button button-outline" type="button" onClick={refresh}>{copy.retry}</button></p>}
  {data&&<>
   {current&&current.status!=='SUBMITTED'?(current.status==='AVAILABLE'||current.status==='AVAILABLE_EARLY'?<div className="assignments-panel"><p>{neutral.availableNow}</p><button type="button" className="button button-gold" disabled={!!selected} onClick={()=>open(current)}>{neutral.open}</button></div>:<p>{neutral.notYet}: <time dateTime={current.opensOn}>{current.opensOn}</time></p>):<p className="assignments-muted">{neutral.noAvailable}</p>}
   {selected&&<section className="assignments-detail">
    {!detail&&<div className="assignments-heading"><h4>{copy.currentOccurrence}</h4><button type="button" className="button button-outline" onClick={exitOccurrence}>{copy.closeDetail}</button></div>}
    {detailError?<p role="alert" className="assignments-error">{copy.detailError} <button type="button" className="button button-outline" onClick={refresh}>{copy.refresh}</button></p>:!detail?<p role="status">{copy.loading}</p>:
     <ClientAttempt key={actorId+':'+membershipId+':'+assignmentId+':'+detail.id} actorId={actorId} membershipId={membershipId} assignmentId={assignmentId} occurrence={{occurrenceId:detail.id}} content={detail.content} language={language} onExit={exitOccurrence} accessBoundary={accessBoundary}/>}
   </section>}
   {receipts.length>0&&<><h3>{neutral.completedResults}</h3><ul className="assignments-occurrences">{receipts.map(item=><li className="assignments-occurrence assignments-receipt" key={item.id}>
    <p>{neutral.receipt}</p><p>{neutral.actualDate}: <time dateTime={item.completedOn??undefined}>{item.completedOn}</time></p>
    <div className="client-attempt"><AttemptResult scope={{role:'CLIENT',actorId,membershipId,assignmentId,occurrenceId:item.id}} language={language} accessBoundary={accessBoundary}/></div>
   </li>)}</ul></>}
   <button type="button" className="button button-outline" disabled={!!selected} onClick={refresh}>{copy.refresh}</button>
  </>}
 </section>
}
