import type {OccurrenceRow} from './series-state.js'
import type {SeriesSchedule} from './series-schedule.js'
export type SeriesRowFields={mode:'single'|'calendar'|'afterCompletion';total:number;firstDate:string;earlyOpeningDays:number;
  intervalDays:number|null;missedPolicy:'continue'|'pause'|null;today:string;occurrences:OccurrenceRow[];finishedAt?:string|null;finishedDate?:string|null}
export function storedSchedule(row:SeriesRowFields):SeriesSchedule{
  const common={firstDate:row.firstDate,earlyOpeningDays:row.earlyOpeningDays}
  if(row.mode==='single')return {...common,mode:'single',total:1}
  if(row.intervalDays===null)throw new Error('Missing recurring interval')
  if(row.mode==='calendar')return {...common,mode:'calendar',total:row.total,intervalDays:row.intervalDays,missedPolicy:row.missedPolicy??'continue'}
  return {...common,mode:'afterCompletion',total:row.total,intervalDays:row.intervalDays}
}