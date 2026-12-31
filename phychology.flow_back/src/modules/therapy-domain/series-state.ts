import {addCalendarDays,type SeriesSchedule} from './series-schedule.js'

export type DecisionRow={id:string;revision:number;kind:'CANCEL'|'TRANSFER';previousPlannedDate:string;previousOpensOn:string;
  plannedDate:string|null;opensOn:string|null;createdAt:string;deadlineDate:string|null;boundaryOccurrenceId:string|null}
export type DecisionDto=Omit<DecisionRow,'deadlineDate'|'boundaryOccurrenceId'>
export type OccurrenceRow={id:string;slotNo:number;plannedDate:string;opensOn:string;submittedAt:string|null;completedOn:string|null;decisions:DecisionRow[]}
export type OccurrenceStatus='NOT_YET_OPEN'|'AVAILABLE_EARLY'|'AVAILABLE'|'MISSED'|'SUBMITTED'|'PAUSED'|'CANCELLED'|'FINISHED'
export type ClientOccurrenceDto={id:string;slotNo:number;nominalPlannedDate:string;nominalOpensOn:string;plannedDate:string;opensOn:string;
  submittedAt:string|null;completedOn:string|null;status:OccurrenceStatus}
export type OccurrenceDto=ClientOccurrenceDto&{decisionRevision:number;decisions:DecisionDto[];canCancel:boolean;transferWindow:{earliestDate:string;latestDate:string}|null}
export type SeriesState={items:OccurrenceDto[];completed:number;total:number;cancelled:number;nextOccurrenceId:string|null;finishedAt?:string}
export function decisionDto(row:DecisionRow):DecisionDto{
  return {id:row.id,revision:row.revision,kind:row.kind,previousPlannedDate:row.previousPlannedDate,previousOpensOn:row.previousOpensOn,
    plannedDate:row.plannedDate,opensOn:row.opensOn,createdAt:new Date(row.createdAt).toISOString()}
}
export function clientOccurrence(item:OccurrenceDto):ClientOccurrenceDto{
  return {id:item.id,slotNo:item.slotNo,nominalPlannedDate:item.nominalPlannedDate,nominalOpensOn:item.nominalOpensOn,
    plannedDate:item.plannedDate,opensOn:item.opensOn,submittedAt:item.submittedAt,completedOn:item.completedOn,status:item.status}
}
export function clientSeries(state:SeriesState){return {...state,items:state.items.map(clientOccurrence)}}
export function seriesState(schedule:SeriesSchedule,today:string,rows:OccurrenceRow[],finish?:{finishedAt?:string|null;finishedDate?:string|null}):SeriesState{
  const closed=!!finish?.finishedAt;if(closed&&finish?.finishedDate)today=finish.finishedDate
  const ordered=[...rows].sort((a,b)=>a.slotNo-b.slotNo)
  const effective=ordered.map((row,index)=>{
    const latest=row.decisions.at(-1)
    const deadline=latest?.kind==='TRANSFER'?latest.deadlineDate:ordered[index+1]?.plannedDate
    const cancelled=latest?.kind==='CANCEL'
    // Deadline is the next nominal date, never its early opening date.
    const missed=schedule.mode==='calendar'&&!row.submittedAt&&!cancelled&&deadline!==null&&deadline!==undefined&&deadline<=today
    return {row,latest,plannedDate:latest?.plannedDate??(latest?.kind==='CANCEL'?latest.previousPlannedDate:row.plannedDate),
      opensOn:latest?.opensOn??(latest?.kind==='CANCEL'?latest.previousOpensOn:row.opensOn),cancelled,missed}
  })
  const pending=effective.filter(value=>!value.row.submittedAt&&!value.cancelled&&!value.missed)
    .sort((a,b)=>a.plannedDate.localeCompare(b.plannedDate)||a.row.slotNo-b.row.slotNo)
  const next=pending[0],paused=schedule.mode==='calendar'&&schedule.missedPolicy==='pause'&&effective.some(value=>value.missed)
  const items:OccurrenceDto[]=effective.map(value=>{
    const {row,latest,plannedDate,opensOn}=value
    const status:OccurrenceStatus=row.submittedAt?'SUBMITTED':value.cancelled?'CANCELLED':value.missed?'MISSED':closed?'FINISHED':
      paused?'PAUSED':row.id!==next?.row.id||today<opensOn?'NOT_YET_OPEN':today<plannedDate?'AVAILABLE_EARLY':'AVAILABLE'
    return {id:row.id,slotNo:row.slotNo,nominalPlannedDate:row.plannedDate,nominalOpensOn:row.opensOn,plannedDate,opensOn,status,
      submittedAt:row.submittedAt?new Date(row.submittedAt).toISOString():null,completedOn:row.completedOn,
      decisionRevision:latest?.revision??0,decisions:row.decisions.map(decisionDto),canCancel:!closed&&status==='MISSED',transferWindow:null}
  })
  // Conservative, explicitly bounded transfer: no competing unresolved miss
  // or current transferred slot, no due/window overlap, no invented final deadline.
  if(!closed&&schedule.mode==='calendar'){
    const misses=items.filter(i=>i.status==='MISSED')
    const candidate=next?items.find(i=>i.id===next.row.id):undefined
    if(misses.length===1&&candidate&&candidate.decisionRevision===0&&candidate.opensOn>today){
      const miss=misses[0]!
      const otherTransfer=items.some(i=>i.id!==miss.id&&i.decisions.at(-1)?.kind==='TRANSFER'&&i.status!=='SUBMITTED'&&i.status!=='CANCELLED'&&i.status!=='MISSED')
      const intervening=items.filter(i=>i.slotNo>miss.slotNo&&i.slotNo<candidate.slotNo)
      if(candidate.slotNo>miss.slotNo&&!otherTransfer&&intervening.every(i=>i.status==='SUBMITTED'||i.status==='CANCELLED')){
        try{
          const terminalDates=intervening.flatMap(i=>[i.nominalPlannedDate,i.plannedDate,...(i.completedOn?[i.completedOn]:[])])
          const latestTerminal=terminalDates.sort().at(-1)
          const minAfterTerminal=latestTerminal?addCalendarDays(latestTerminal,1):today
          const earliestDate=minAfterTerminal>today?minAfterTerminal:today
          const latestDate=addCalendarDays(candidate.opensOn,-1)
          if(earliestDate<=latestDate)miss.transferWindow={earliestDate,latestDate}
        }catch{/* bounded calendar overflow means no safe transfer window */}
      }
    }
  }
  return {items,completed:items.filter(item=>item.status==='SUBMITTED').length,total:schedule.total,
    cancelled:items.filter(item=>item.status==='CANCELLED').length,nextOccurrenceId:closed?null:next?.row.id??null,...(closed?{finishedAt:new Date(finish!.finishedAt!).toISOString()}:{})}
}