import {useLayoutEffect,useRef} from 'react'
import {ASSIGNMENT_LIMIT} from '@/entities/assignment'
import type {Language} from '@/shared/i18n'
import {assignmentsCopy} from './copy'
import {Availability,Pagination,ScheduleMeta} from './components'
import {useClientAssignments} from './model/useClientAssignments'
import {ClientAttempt} from '@/features/client-attempt'
import {ClientSeries} from './ClientSeries'
import './assignments.css'

export function ClientAssignments({actorId,membershipId,language,close,accessBoundary}:{actorId:string;membershipId:string;language:Language;close:()=>void;accessBoundary:()=>void}){
 const copy=assignmentsCopy[language],heading=useRef<HTMLHeadingElement>(null),detailHeading=useRef<HTMLHeadingElement>(null)
 const {page,state,selected,detail,detailError,change,refresh,open,closeDetail:closeAssignment}=useClientAssignments({actorId,membershipId,language,accessBoundary})
 useLayoutEffect(()=>{heading.current?.focus()},[])
 useLayoutEffect(()=>{if(detail)detailHeading.current?.focus()},[detail])
 function closeDetail(){closeAssignment();heading.current?.focus()}
 function closeSeries(){refresh();heading.current?.focus()}
 const recurring=!!selected&&selected.schedule.mode!=='single'
 return <section className="assignments-workspace">
  <div className="assignments-heading"><h2 tabIndex={-1} ref={heading}>{copy.title}</h2><button type="button" className="button button-outline" disabled={recurring||detail?.content.kind==='BUILT_IN'} onClick={close}>{copy.close}</button></div>
  <p className="assignments-muted">{copy.clientIntro}</p>
  {state.kind==='loading'&&<p role="status" className="assignments-status">{copy.loading}</p>}
  {state.kind==='error'&&<p role="alert" className="assignments-error">{copy.error} <button type="button" className="button button-outline" onClick={refresh}>{copy.retry}</button></p>}
  {state.kind==='ready'&&<>
   {!state.data.items.length?<p>{copy.empty}</p>:<ul className="assignments-list">{state.data.items.map(item=><li className="assignments-item" key={item.id}>
    <div className="assignments-heading"><h3>{item.source.title}</h3>{!(recurring&&selected?.id===item.id)&&<Availability schedule={item.schedule} copy={copy}/>}</div>
    <p className="assignments-muted">{item.source.kind==='BUILT_IN'?copy.builtIn+' · '+copy.version+' '+item.source.versionNumber:copy.external}</p>{!(recurring&&selected?.id===item.id)&&<ScheduleMeta schedule={item.schedule} copy={copy} client/>}
    {(item.schedule.mode!=='single'||item.schedule.availability!=='NOT_YET_OPEN')&&<button type="button" className="button button-outline" disabled={!!selected} onClick={()=>open(item)}>{item.schedule.mode==='single'?copy.details:copy.seriesOpen}</button>}
   </li>)}</ul>}
   {selected&&<section className="assignments-detail">
    <div className="assignments-heading"><h3 ref={detailHeading} tabIndex={-1}>{detail?.content.title??selected.source.title}</h3>{!recurring&&detail?.content.kind!=='BUILT_IN'&&<button type="button" className="button button-outline" onClick={closeDetail}>{copy.closeDetail}</button>}</div>
    {selected.schedule.mode!=='single'?<ClientSeries key={actorId+':'+membershipId+':'+selected.id} actorId={actorId} membershipId={membershipId} assignmentId={selected.id} schedule={selected.schedule} language={language} close={closeSeries} accessBoundary={accessBoundary}/>:detailError?<p role="alert" className="assignments-error">{detailError==='not-open'?copy.detailNotOpen:copy.detailError} <button type="button" className="button button-outline" onClick={refresh}>{copy.refresh}</button></p>:
     !detail?<p role="status" className="assignments-status">{copy.loading}</p>:<>
      {detail.content.kind==='BUILT_IN'?<ClientAttempt key={actorId+':'+membershipId+':'+detail.id} actorId={actorId} membershipId={membershipId} assignmentId={detail.id} content={detail.content} language={language} onExit={closeDetail} accessBoundary={accessBoundary}/>:<><p className="assignments-muted">{copy.viewOnly}</p><p className="assignments-warning">{copy.externalWarning}</p><a className="button button-outline" href={detail.content.url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">{copy.externalOpen}</a></>}
     </>}
   </section>}
   <Pagination page={page} total={state.data.total} limit={ASSIGNMENT_LIMIT} copy={copy} disabled={!!selected} change={change}/>
   <button type="button" className="button button-outline" disabled={recurring||detail?.content.kind==='BUILT_IN'} onClick={refresh}>{copy.refresh}</button>
  </>}
 </section>
}
