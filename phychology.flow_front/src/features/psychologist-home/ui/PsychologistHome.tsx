import {Link} from 'react-router'
import {Icon,type IconName} from '@/shared/ui'
import {translations,type Language} from '@/shared/i18n'
import {homeCopy} from '../model/copy'
import {usePsychologistHome} from '../model/usePsychologistHome'

type HomeProps={actorId:string;verified:boolean;language:Language;userName:string;links:{clients:string;tests:string;protocols:string}}
const icons:IconName[]=['users','clipboard','squareCheck','mail']
export function PsychologistHome({actorId,verified,language,userName,links}:HomeProps){
 const copy=homeCopy[language],{state,retry}=usePsychologistHome(actorId,verified)
 const data=state.kind==='ready'?state.data:null
 const metrics=data?[data.metrics.linkedClients,data.metrics.assignments,data.metrics.completedPassages,data.metrics.activeInvitations]:null
 const metricLabels=[copy.linked,copy.assignments,copy.passages,copy.invitations]
 const availability={NOT_YET_OPEN:copy.notOpen,AVAILABLE_EARLY:copy.early,AVAILABLE:copy.available,PAUSED:copy.paused,COMPLETED:copy.completed,ENDED_WITH_MISSES:copy.ended}
 return <section className="dashboard-real-home">
  <div className="dashboard-welcome"><div><h1>{translations[language].authGreeting} {userName}</h1><p>{copy.summary}</p></div><Link className="button button-gold" to={links.clients}><Icon name="users"/>{copy.allCards}</Link></div>
  {data?<>
   <ul className="dashboard-metrics" aria-label={copy.summary}>{metricLabels.map((label,index)=><li key={label} className="dashboard-card dashboard-metric"><span className={'dashboard-tile '+(index===0||index===3?'gold':'blue')}><Icon name={icons[index]}/></span><span><strong>{metrics?.[index]}</strong><span className="dashboard-metric-label">{label}</span></span></li>)}</ul>
   <p className="dashboard-home-note">{copy.metricsNote}</p>
   <div className="dashboard-lists">
    <section className="dashboard-card dashboard-list-card" aria-labelledby="home-recent-clients">
     <div className="dashboard-card-heading"><h2 id="home-recent-clients">{copy.recentClients}</h2><Link className="text-button" to={links.clients}>{copy.allCards}<Icon name="arrow"/></Link></div>
     {data.clients.length?<ul className="dashboard-client-list">{data.clients.map(client=><li key={client.cardId} className="dashboard-home-client"><span className="dashboard-initial" aria-hidden="true">{Array.from(client.pseudonym)[0]?.toLocaleUpperCase(language)}</span><div className="dashboard-client-meta"><b>{client.pseudonym} · #{client.number}</b><span>{copy.protocol}: {client.protocolTitle}</span><span>{copy.stage}: {client.stageTitle}</span></div></li>)}</ul>:<p className="dashboard-empty">{copy.noClients}</p>}
    </section>
    <section className="dashboard-card dashboard-list-card" aria-labelledby="home-recent-assignments">
     <div className="dashboard-card-heading"><h2 id="home-recent-assignments">{copy.recentAssignments}</h2><Link className="text-button" to={links.clients}>{copy.allCards}<Icon name="arrow"/></Link></div>
     {data.recentAssignments.length?<ul className="dashboard-task-list">{data.recentAssignments.map(assignment=><li key={assignment.assignmentId} className="dashboard-home-assignment"><span className="dashboard-tile blue"><Icon name={assignment.kind==='BUILT_IN'?'clipboard':'layers'}/></span><div className="dashboard-task-meta"><b>{assignment.title}</b><span>{assignment.pseudonym} · {assignment.kind==='BUILT_IN'?copy.builtIn:copy.external}</span>{assignment.nextPlannedDate&&<span>{copy.nextDate}: <time dateTime={assignment.nextPlannedDate}>{assignment.nextPlannedDate}</time></span>}</div><div className="dashboard-home-status"><span className="dashboard-task-status">{availability[assignment.availability]}</span>{assignment.linkOnly?<span>{copy.untracked}</span>:<span>{copy.completed}: {assignment.completed}/{assignment.total}</span>}</div></li>)}</ul>:<p className="dashboard-empty">{copy.noAssignments}</p>}
     <p className="dashboard-home-note">{copy.historyNote}</p>
    </section>
   </div>
  </>:<section className="dashboard-card dashboard-list-card"><p role={state.kind==='error'?'alert':'status'} className="dashboard-home-note">{state.kind==='loading'?copy.loading:state.kind==='retired'?copy.retired:copy.failed}</p>{state.kind!=='loading'&&<button type="button" className="button button-outline" onClick={retry}>{copy.retry}</button>}</section>}
  <section className="dashboard-card dashboard-quick" aria-labelledby="home-quick-actions"><h2 id="home-quick-actions">{copy.quick}</h2><div className="dashboard-quick-grid dashboard-home-actions">
   <Link className="dashboard-tile gold" to={links.clients}><Icon name="users"/><span>{copy.clients}</span></Link>
   <Link className="dashboard-tile blue" to={links.tests}><Icon name="layers"/><span>{copy.tests}</span></Link>
   <Link className="dashboard-tile blue" to={links.protocols}><Icon name="list"/><span>{copy.protocols}</span></Link>
  </div></section>
 </section>
}