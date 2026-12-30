import type {AssignmentSchedule} from '@/entities/assignment'
import type {AssignmentsCopy} from './copy'
export function ScheduleMeta({schedule,copy}:{schedule:AssignmentSchedule;copy:AssignmentsCopy}){
 return <dl className="assignments-meta">
  <div><dt>{copy.date}</dt><dd><time dateTime={schedule.firstDate}>{schedule.firstDate}</time></dd></div>
  <div><dt>{copy.opensOn}</dt><dd><time dateTime={schedule.opensOn}>{schedule.opensOn}</time></dd></div>
  <div><dt>{copy.timezone}</dt><dd>{schedule.timeZone}</dd></div>
  <div><dt>{copy.early}</dt><dd>{schedule.earlyOpeningDays}</dd></div>
  {schedule.mode!=='single'&&<><div><dt>{copy.scheduleMode}</dt><dd>{schedule.mode==='calendar'?copy.calendar:copy.afterCompletion} · {schedule.intervalDays}</dd></div><div><dt>{copy.completed}</dt><dd>{schedule.completed} / {schedule.total}</dd></div>{schedule.nextPlannedDate&&<div><dt>{copy.nextDate}</dt><dd><time dateTime={schedule.nextPlannedDate}>{schedule.nextPlannedDate}</time></dd></div>}{schedule.nextOpensOn&&<div><dt>{copy.nextOpen}</dt><dd><time dateTime={schedule.nextOpensOn}>{schedule.nextOpensOn}</time></dd></div>}</>}
 </dl>
}
export function Availability({schedule,copy}:{schedule:AssignmentSchedule;copy:AssignmentsCopy}){
 return <span className="assignments-badge">{schedule.availability==='NOT_YET_OPEN'?copy.notOpen:schedule.availability==='AVAILABLE_EARLY'?copy.availableEarly:schedule.availability==='COMPLETED'?copy.completed:schedule.availability==='ENDED_WITH_MISSES'?copy.endedWithMisses:copy.available}</span>
}
export function Pagination({page,total,limit,disabled,copy,change}:{page:number;total:number;limit:number;disabled:boolean;copy:AssignmentsCopy;change:(page:number)=>void}){
 const pages=Math.max(1,Math.min(10000,Math.ceil(total/limit)))
 return <div className="assignments-pagination" role="group" aria-label={copy.page}>
  <button type="button" className="button button-outline" disabled={disabled||page<=1} onClick={()=>change(page-1)}>{copy.previous}</button><span>{copy.page} {page} / {Math.max(page,pages)}</span><button type="button" className="button button-outline" disabled={disabled||page>=pages} onClick={()=>change(page+1)}>{copy.next}</button>
 </div>
}
