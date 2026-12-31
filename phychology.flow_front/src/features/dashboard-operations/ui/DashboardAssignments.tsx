import {useRef} from 'react'
import {Link} from 'react-router'
import {Icon} from '@/shared/ui'
import type {Language} from '@/shared/i18n'
import {dashboardAssignmentLastPage} from '@/entities/psychologist-home'
import {operationsCopy} from '../model/copy'
import {useDashboardAssignments} from '../model/useDashboardOperation'
import './dashboardOperations.css'
export function DashboardAssignments({actorId,verified,language,clientsLink}:{actorId:string;verified:boolean;language:Language;clientsLink:string}){
 const copy=operationsCopy[language],{state,page,change,retry}=useDashboardAssignments(actorId,verified)
 const heading=useRef<HTMLHeadingElement>(null)
 const data=state.kind==='ready'?state.data:null,last=data?dashboardAssignmentLastPage(data.total,data.limit):1
 const availability={NOT_YET_OPEN:copy.notOpen,AVAILABLE_EARLY:copy.early,AVAILABLE:copy.available,PAUSED:copy.paused,COMPLETED:copy.completed,ENDED_WITH_MISSES:copy.ended,FINISHED:copy.finished}
 const mode={single:copy.single,calendar:copy.calendar,afterCompletion:copy.afterCompletion}
 return <section className="dashboard-operations">
  <div className="dashboard-welcome"><div><h1 ref={heading} tabIndex={-1}>{copy.assignments}</h1><p>{copy.assignmentsIntro}</p></div><Link className="button button-gold" to={clientsLink}><Icon name="users"/>{copy.clients}</Link></div>
  {data?<section className="dashboard-card dashboard-list-card">
   <div className="dashboard-card-heading"><h2>{copy.total}: {data.total}</h2><button type="button" className="button button-outline" onClick={()=>{heading.current?.focus();retry()}}>{copy.retry}</button></div>
   {data.items.length?<ul className="dashboard-task-list">{data.items.map(assignment=><li key={assignment.assignmentId} className="dashboard-operations-assignment">
    <span className="dashboard-tile blue"><Icon name={assignment.kind==='BUILT_IN'?'clipboard':'layers'}/></span>
    <div className="dashboard-task-meta"><b>{assignment.title}</b><span>{copy.client}: {assignment.pseudonym}</span><span>{assignment.kind==='BUILT_IN'?copy.builtIn:copy.external} · {mode[assignment.mode]}</span>{assignment.nextPlannedDate&&<span>{copy.nextPlannedDate}: <time dateTime={assignment.nextPlannedDate}>{assignment.nextPlannedDate}</time></span>}</div>
    <div className="dashboard-operations-status"><span className="dashboard-task-status">{availability[assignment.availability]}</span>{assignment.linkOnly?<span>{copy.untracked}</span>:<span>{copy.completed}: {assignment.completed}/{assignment.total}</span>}</div>
   </li>)}</ul>:<p className="dashboard-empty">{copy.noAssignments}</p>}
   <div className="dashboard-operations-pagination" role="group" aria-label={copy.page}><button type="button" className="button button-outline" disabled={page<=1} onClick={()=>{heading.current?.focus();change(page-1)}}>{copy.previous}</button><span>{copy.page} {page} / {last}</span><button type="button" className="button button-outline" disabled={page>=last} onClick={()=>{heading.current?.focus();change(page+1)}}>{copy.next}</button></div>
  </section>:<section className="dashboard-card dashboard-list-card"><p role={state.kind==='error'?'alert':'status'} className="dashboard-operations-note">{state.kind==='loading'?copy.loading:state.kind==='retired'?copy.retired:copy.assignmentError}</p>{state.kind!=='loading'&&<button type="button" className="button button-outline" onClick={()=>{heading.current?.focus();retry()}}>{copy.retry}</button>}</section>}
 </section>
}