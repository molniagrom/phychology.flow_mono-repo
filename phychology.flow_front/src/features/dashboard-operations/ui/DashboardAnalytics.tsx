import {useRef} from 'react'
import {Link} from 'react-router'
import type {Language} from '@/shared/i18n'
import {Icon,type IconName} from '@/shared/ui'
import {operationsCopy} from '../model/copy'
import {useDashboardAnalytics} from '../model/useDashboardOperation'
import './dashboardOperations.css'
function FactGroup({title,items,note}:{title:string;items:[string,number][];note?:string}){
 return <section className="dashboard-card dashboard-operations-card"><h2>{title}</h2><dl>{items.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>{note&&<p className="dashboard-operations-note">{note}</p>}</section>
}
export function DashboardAnalytics({actorId,verified,language,assignmentsLink}:{actorId:string;verified:boolean;language:Language;assignmentsLink:string}){
 const copy=operationsCopy[language],{state,retry}=useDashboardAnalytics(actorId,verified)
 const heading=useRef<HTMLHeadingElement>(null)
 const data=state.kind==='ready'?state.data:null
 const icons:IconName[]=['users','clipboard','squareCheck','mail']
 const labels=[copy.linked,copy.assignedTests,copy.passages,copy.invitations]
 const values=data?[data.metrics.linkedClients,data.metrics.assignments,data.metrics.completedPassages,data.metrics.activeInvitations]:null
 return <section className="dashboard-operations">
  <div className="dashboard-welcome"><div><h1 ref={heading} tabIndex={-1}>{copy.analytics}</h1><p>{copy.analyticsIntro}</p></div><Link className="button button-gold" to={assignmentsLink}><Icon name="list"/>{copy.assignments}</Link></div>
  {data?<>
   <ul className="dashboard-metrics">{labels.map((label,i)=><li key={label} className="dashboard-card dashboard-metric"><span className={'dashboard-tile '+(i===0||i===3?'gold':'blue')}><Icon name={icons[i]}/></span><span><strong>{values?.[i]}</strong><span className="dashboard-metric-label">{label}</span></span></li>)}</ul>
   {!data.metrics.assignments&&!Object.values(data.history).some(Boolean)&&<p className="dashboard-operations-note">{copy.noRecords}</p>}
   <div className="dashboard-operations-grid">
    <FactGroup title={copy.completion} items={[[copy.none,data.assignmentProgress.noRecordedCompletion],[copy.partial,data.assignmentProgress.partiallyCompleted],[copy.full,data.assignmentProgress.fullyCompleted],[copy.untracked,data.assignmentProgress.linkOnly]]} note={copy.completionNote}/>
    <FactGroup title={copy.sources} items={[[copy.builtInTests,data.passages.builtIn],[copy.externalTests,data.passages.external]]}/>
    <FactGroup title={copy.history} items={[[copy.manualBuiltIn,data.history.manualBuiltIn],[copy.manualExternal,data.history.manualExternal],[copy.importedBuiltIn,data.history.importedBuiltIn],[copy.importedExternal,data.history.importedExternal]]} note={copy.historyNote}/>
   </div>
   <div><button type="button" className="button button-outline" onClick={()=>{heading.current?.focus();retry()}}>{copy.retry}</button></div>
  </>:<section className="dashboard-card dashboard-list-card"><p role={state.kind==='error'?'alert':'status'} className="dashboard-operations-note">{state.kind==='loading'?copy.loading:state.kind==='retired'?copy.retired:copy.analyticsError}</p>{state.kind!=='loading'&&<button type="button" className="button button-outline" onClick={()=>{heading.current?.focus();retry()}}>{copy.retry}</button>}</section>}
 </section>
}