import type {SeriesSchedule} from './series-schedule.js'
export type OccurrenceRow={id:string;slotNo:number;plannedDate:string;opensOn:string;submittedAt:string|null;completedOn:string|null}
export type OccurrenceStatus='NOT_YET_OPEN'|'AVAILABLE_EARLY'|'AVAILABLE'|'MISSED'|'SUBMITTED'
export type OccurrenceDto=OccurrenceRow&{status:OccurrenceStatus}
export type SeriesState={items:OccurrenceDto[];completed:number;total:number;nextOccurrenceId:string|null}
export function seriesState(schedule:SeriesSchedule,today:string,rows:OccurrenceRow[]):SeriesState{
  const ordered=[...rows].sort((a,b)=>a.slotNo-b.slotNo)
  const missed=new Set<string>()
  if(schedule.mode==='calendar'){
    for(let i=0;i<ordered.length-1;i++){
      const row=ordered[i]!,next=ordered[i+1]!
      if(!row.submittedAt&&next.plannedDate<=today)missed.add(row.id)
    }
  }
  const next=ordered.find(row=>!row.submittedAt&&!missed.has(row.id))
  const items=ordered.map(row=>{
    const status:OccurrenceStatus=row.submittedAt?'SUBMITTED':missed.has(row.id)?'MISSED':
      row.id!==next?.id||today<row.opensOn?'NOT_YET_OPEN':today<row.plannedDate?'AVAILABLE_EARLY':'AVAILABLE'
    return {...row,submittedAt:row.submittedAt?new Date(row.submittedAt).toISOString():null,status}
  })
  return {items,completed:items.filter(item=>item.status==='SUBMITTED').length,total:schedule.total,nextOccurrenceId:next?.id??null}
}