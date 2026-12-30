import {useLayoutEffect,useRef} from 'react'
import type {RecurringSchedule} from '@/entities/assignment'
import {PsychSubmittedAttempt} from '@/features/client-attempt'
import type {Language} from '@/shared/i18n'
import {attemptCopy} from '@/features/client-attempt/copy'
import {assignmentsCopy} from './copy'
import {OccurrenceRow,SeriesProgress} from './SeriesComponents'
import {usePsychSeries} from './model/usePsychSeries'
export function PsychSeries({actorId,cardId,assignmentId,schedule,language,close,accessBoundary}:{actorId:string;cardId:string;assignmentId:string;schedule:RecurringSchedule;language:Language;close:()=>void;accessBoundary:()=>void}){
 const copy=assignmentsCopy[language],heading=useRef<HTMLHeadingElement>(null)
 const {state,selected,refresh,openSubmitted,closeSubmitted}=usePsychSeries({actorId,cardId,assignmentId,total:schedule.total,accessBoundary})
 useLayoutEffect(()=>{heading.current?.focus()},[])
 const data=state.kind==='ready'?state.data:null
 return <section className="assignments-series">
  <div className="assignments-heading"><h3 ref={heading} tabIndex={-1}>{copy.series}</h3><button type="button" className="button button-outline" onClick={close}>{copy.seriesClose}</button></div>
  {state.kind==='loading'&&<p role="status" className="assignments-status">{copy.loading}</p>}
  {state.kind==='retired'&&<p role="status" className="assignments-status">{copy.auth}</p>}
  {state.kind==='error'&&<p role="alert" className="assignments-error">{copy.seriesError} <button className="button button-outline" type="button" onClick={refresh}>{copy.retry}</button></p>}
  {data&&<><SeriesProgress data={data} copy={copy}/><ul className="assignments-occurrences">{data.items.map(item=><OccurrenceRow key={item.id} item={item} copy={copy}>
    {item.status==='SUBMITTED'&&(selected?.id===item.id?<PsychSubmittedAttempt key={actorId+':'+cardId+':'+assignmentId+':'+item.id} actorId={actorId} cardId={cardId} assignmentId={assignmentId} occurrence={{occurrenceId:item.id,slotNo:item.slotNo}} language={language} close={()=>{closeSubmitted();heading.current?.focus()}} accessBoundary={accessBoundary}/>:<button type="button" className="button button-outline" disabled={!!selected} onClick={()=>openSubmitted(item)}>{attemptCopy[language].psychOpen}</button>)}
   </OccurrenceRow>)}</ul>{schedule.mode==='afterCompletion'&&data.items.length<data.total&&<p className="assignments-muted">{copy.seriesWait}</p>}<button type="button" className="button button-outline" onClick={refresh}>{copy.refresh}</button></>}
 </section>
}
