import {useLayoutEffect,useRef} from 'react'
import type {RecurringSchedule} from '@/entities/assignment'
import {AttemptResult,ClientAttempt} from '@/features/client-attempt'
import type {Language} from '@/shared/i18n'
import {assignmentsCopy} from './copy'
import {OccurrenceRow,SeriesProgress} from './SeriesComponents'
import {useClientSeries} from './model/useClientSeries'
export function ClientSeries({actorId,membershipId,assignmentId,schedule,language,close,accessBoundary}:{actorId:string;membershipId:string;assignmentId:string;schedule:RecurringSchedule;language:Language;close:()=>void;accessBoundary:()=>void}){
 const copy=assignmentsCopy[language],heading=useRef<HTMLHeadingElement>(null)
 const {state,selected,detail,detailError,refresh,open,closeOccurrence}=useClientSeries({actorId,membershipId,assignmentId,total:schedule.total,accessBoundary})
 useLayoutEffect(()=>{heading.current?.focus()},[])
 function exitOccurrence(){closeOccurrence();heading.current?.focus()}
 const data=state.kind==='ready'?state.data:null
 const upcoming=data?.items.filter(i=>i.status!=='SUBMITTED')??[],receipts=data?.items.filter(i=>i.status==='SUBMITTED')??[]
 return <section className="assignments-series">
  <div className="assignments-heading"><h3 ref={heading} tabIndex={-1}>{copy.series}</h3><button type="button" className="button button-outline" disabled={!!detail} onClick={close}>{copy.seriesClose}</button></div>
  {state.kind==='loading'&&<p role="status" className="assignments-status">{copy.loading}</p>}
  {state.kind==='retired'&&<p role="status" className="assignments-status">{copy.auth}</p>}
  {state.kind==='error'&&<p role="alert" className="assignments-error">{copy.seriesError} <button className="button button-outline" type="button" onClick={refresh}>{copy.retry}</button></p>}
  {data&&<><SeriesProgress data={data} copy={copy}/>
   {upcoming.length>0&&<><h3>{copy.upcoming}</h3><ul className="assignments-occurrences">{upcoming.map(item=><OccurrenceRow key={item.id} item={item} copy={copy} showPauseNotice={false} closed={!!data.finishedAt}>
    {item.id===data.nextOccurrenceId&&(item.status==='AVAILABLE'||item.status==='AVAILABLE_EARLY')&&<button type="button" className="button button-gold" disabled={!!selected} onClick={()=>open(item)}>{copy.openOccurrence}</button>}
   </OccurrenceRow>)}</ul></>}
   {data.nextOccurrenceId&&!data.items.some(i=>i.id===data.nextOccurrenceId&&(i.status==='AVAILABLE'||i.status==='AVAILABLE_EARLY'||i.status==='PAUSED'))&&<p className="assignments-muted">{copy.noCurrent}</p>}{data.items.some(i=>i.status==='PAUSED')&&<p role="status" className="assignments-paused">{copy.pausedNotice}</p>}
   {!data.finishedAt&&schedule.mode==='afterCompletion'&&data.items.length<data.total&&<p className="assignments-muted">{copy.seriesWait}</p>}
   {selected&&<section className="assignments-detail">
    {!detail&&<div className="assignments-heading"><h4>{copy.currentOccurrence} №{selected.slotNo}</h4><button type="button" className="button button-outline" onClick={exitOccurrence}>{copy.closeDetail}</button></div>}
    {detailError?<p role="alert" className="assignments-error">{copy.detailError} <button type="button" className="button button-outline" onClick={refresh}>{copy.refresh}</button></p>:!detail?<p role="status">{copy.loading}</p>:
     <ClientAttempt key={actorId+':'+membershipId+':'+assignmentId+':'+detail.id} actorId={actorId} membershipId={membershipId} assignmentId={assignmentId} occurrence={{occurrenceId:detail.id,slotNo:detail.slotNo}} content={detail.content} language={language} onExit={exitOccurrence} accessBoundary={accessBoundary}/>}
   </section>}
   {receipts.length>0&&<><h3>{copy.receipts}</h3><ul className="assignments-occurrences">{receipts.map(item=><OccurrenceRow key={item.id} item={item} copy={copy}>
    <div className="client-attempt">
     <AttemptResult scope={{role:'CLIENT',actorId,membershipId,assignmentId,occurrenceId:item.id}} slotNo={item.slotNo} language={language} accessBoundary={accessBoundary}/>
    </div>
   </OccurrenceRow>)}</ul></>}
   <button type="button" className="button button-outline" disabled={!!selected} onClick={refresh}>{copy.refresh}</button>
  </>}
 </section>
}
