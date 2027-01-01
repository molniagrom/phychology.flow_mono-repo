import type {AssignmentRow} from './assignment.repository.js'
import {storedSchedule} from '../therapy-domain/series-row.js'
import {seriesState,type OccurrenceDto,type SeriesState} from '../therapy-domain/series-state.js'

type OpenStatus='NOT_YET_OPEN'|'AVAILABLE_EARLY'|'AVAILABLE'
type ClientAvailability=OpenStatus|'WAITING'|'CLOSED'
export type ClientSchedule={mode:AssignmentRow['mode'];availability:ClientAvailability;nextOccurrenceId:string|null;nextPlannedDate:string|null;nextOpensOn:string|null;submittedAt:string|null}
export type ClientOccurrence=
  |{id:string;status:'SUBMITTED';plannedDate:null;opensOn:null;submittedAt:string;completedOn:string}
  |{id:string;status:OpenStatus;plannedDate:string;opensOn:string;submittedAt:null;completedOn:null}

function openStatus(status:OccurrenceDto['status']):status is OpenStatus{
  return status==='AVAILABLE'||status==='AVAILABLE_EARLY'||status==='NOT_YET_OPEN'
}
export function visibleOccurrence(item:OccurrenceDto):ClientOccurrence|null{
  if(item.status==='SUBMITTED'&&item.submittedAt&&item.completedOn)return {id:item.id,status:'SUBMITTED',plannedDate:null,opensOn:null,submittedAt:item.submittedAt,completedOn:item.completedOn}
  if(openStatus(item.status))return {id:item.id,status:item.status,plannedDate:item.plannedDate,opensOn:item.opensOn,submittedAt:null,completedOn:null}
  return null
}
export function currentClientOccurrence(state:SeriesState){
  const next=state.items.find(item=>item.id===state.nextOccurrenceId)
  return next&&openStatus(next.status)?next:null
}
export function clientSeriesProjection(state:SeriesState){
  const next=currentClientOccurrence(state)
  const items:ClientOccurrence[]=[]
  for(const item of state.items){
    if(item.status!=='SUBMITTED'&&item.id!==next?.id)continue
    const visible=visibleOccurrence(item)
    if(visible)items.push(visible)
  }
  items.sort((a,b)=>a.status==='SUBMITTED'&&b.status==='SUBMITTED'?a.submittedAt.localeCompare(b.submittedAt)||a.id.localeCompare(b.id):a.status==='SUBMITTED'?-1:b.status==='SUBMITTED'?1:0)
  return {items,nextOccurrenceId:next?.id??null}
}
export function clientSchedule(row:AssignmentRow):ClientSchedule{
  const state=seriesState(storedSchedule(row),row.today,row.occurrences,row)
  const submittedAt=row.mode==='single'&&row.kind==='BUILT_IN'?state.items.find(item=>item.status==='SUBMITTED')?.submittedAt??null:null
  const neutral=(availability:'WAITING'|'CLOSED'):ClientSchedule=>({mode:row.mode,availability,nextOccurrenceId:null,nextPlannedDate:null,nextOpensOn:null,submittedAt})
  if(row.finishedAt)return neutral('CLOSED')
  if(row.mode==='single'){
    if(row.externalCompleted||state.items.some(item=>item.status==='SUBMITTED'))return neutral('CLOSED')
    return {mode:'single',availability:row.availability,nextOccurrenceId:null,nextPlannedDate:row.firstDate,nextOpensOn:row.opensOn,submittedAt:null}
  }
  const next=currentClientOccurrence(state)
  if(!next)return neutral(state.nextOccurrenceId?'WAITING':'CLOSED')
  return {mode:row.mode,availability:next.status as OpenStatus,nextOccurrenceId:next.id,nextPlannedDate:next.plannedDate,nextOpensOn:next.opensOn,submittedAt:null}
}
