import {useLayoutEffect,useRef} from 'react'
import type {RecurringSchedule,ResultVisibility} from '@/entities/assignment'
import {PsychSubmittedAttempt} from '@/features/client-attempt'
import type {Language} from '@/shared/i18n'
import {attemptCopy} from '@/features/client-attempt/copy'
import {assignmentsCopy} from './copy'
import {OccurrenceRow,SeriesProgress} from './SeriesComponents'
import {usePsychSeries} from './model/usePsychSeries'
export function PsychSeries({actorId,cardId,assignmentId,visibility,schedule,language,close,accessBoundary}:{actorId:string;cardId:string;assignmentId:string;visibility:ResultVisibility;schedule:RecurringSchedule;language:Language;close:()=>void;accessBoundary:()=>void}){
 const copy=assignmentsCopy[language],heading=useRef<HTMLHeadingElement>(null),decisionHeading=useRef<HTMLHeadingElement>(null)
 const model=usePsychSeries({actorId,cardId,assignmentId,total:schedule.total,accessBoundary})
 const {state,selected,draft,pending,issue,checked,busy,notice}=model
 useLayoutEffect(()=>{heading.current?.focus()},[])
 useLayoutEffect(()=>{if(draft||pending)decisionHeading.current?.focus();else if(notice)heading.current?.focus()},[draft?.item.id,draft?.confirm,pending?.item.id,notice]) // eslint-disable-line react-hooks/exhaustive-deps
 const data=state.kind==='ready'?state.data:null
 const issueText=issue==='conflict'?copy.decisionConflict:issue==='invalid'?copy.transferInvalid:issue==='uncertain'?copy.decisionUncertain:copy.error
 return <section className="assignments-series">
  <div className="assignments-heading"><h3 ref={heading} tabIndex={-1}>{copy.series}</h3><button type="button" className="button button-outline" disabled={busy||!!draft||!!pending} onClick={close}>{copy.seriesClose}</button></div>
  {state.kind==='loading'&&<p role="status" className="assignments-status">{copy.loading}</p>}
  {state.kind==='retired'&&<p role="status" className="assignments-status">{copy.auth}</p>}
  {state.kind==='error'&&<p role="alert" className="assignments-error">{copy.seriesError} <button className="button button-outline" type="button" onClick={model.refresh}>{copy.retry}</button></p>}
  {issue&&<p role="alert" className="assignments-error">{issueText}</p>}
  {notice&&<p role="status" className="assignments-status">{copy.decisionSaved}</p>}
  {pending&&<section className="assignments-transfer-confirm"><h4 tabIndex={-1} ref={decisionHeading}>{copy.occurrence} №{pending.item.slotNo} · {pending.input.kind==='CANCEL'?copy.cancelMissed:copy.transfer}</h4>
   <p>{copy.nominalDate}: {pending.item.nominalPlannedDate}</p><p>{copy.previousDate}: {pending.item.plannedDate}{pending.input.kind==='TRANSFER'?' → '+pending.input.plannedDate:''}</p>
   <div className="assignments-actions"><button type="button" className="button button-outline" disabled={busy} onClick={model.check}>{copy.checkList}</button><button type="button" className="button button-gold" disabled={busy||!checked} onClick={model.replay}>{copy.retrySame}</button><button type="button" className="button button-outline" disabled={busy||!checked} onClick={model.discard}>{copy.discardAttempt}</button><button type="button" className="button button-outline" disabled={busy} onClick={model.requestLeave}>{copy.seriesClose}</button></div>
   {model.leaveConfirm&&<div className="assignments-transfer-confirm"><p>{copy.leaveDecisionWarning}</p><div className="assignments-actions"><button type="button" className="button button-outline" onClick={model.cancelLeave}>{copy.back}</button><button type="button" className="button button-outline" onClick={close}>{copy.leaveDecision}</button></div></div>}
  </section>}
  {data&&<><SeriesProgress data={data} copy={copy}/><ul className="assignments-occurrences">{data.items.map(item=><OccurrenceRow key={item.id} item={item} copy={copy} closed={!!data.finishedAt}>
    {item.decisions.length>0&&<details className="assignments-receipt"><summary>{copy.decisionHistory}</summary><ol>{item.decisions.map(event=><li key={event.id}>{event.kind==='CANCEL'?copy.cancelled:copy.transferred} · {copy.previousDate}: {event.previousPlannedDate}{event.plannedDate?' → '+event.plannedDate:''} · {copy.changedAt}: <time dateTime={event.createdAt}>{new Intl.DateTimeFormat(language,{dateStyle:'medium',timeStyle:'short'}).format(new Date(event.createdAt))}</time></li>)}</ol></details>}
    {item.status==='SUBMITTED'&&(selected?.id===item.id?<PsychSubmittedAttempt visibility={visibility} key={actorId+':'+cardId+':'+assignmentId+':'+item.id} actorId={actorId} cardId={cardId} assignmentId={assignmentId} occurrence={{occurrenceId:item.id,slotNo:item.slotNo}} language={language} close={()=>{model.closeSubmitted();heading.current?.focus()}} accessBoundary={accessBoundary}/>:<button type="button" className="button button-outline" disabled={!!selected||!!draft||!!pending||busy} onClick={()=>model.openSubmitted(item)}>{attemptCopy[language].psychOpen}</button>)}
    {!data.finishedAt&&item.status==='MISSED'&&(!draft||draft.item.id!==item.id)&&<>
     {!item.transferWindow&&<p className="assignments-transfer-unavailable">{copy.transferUnavailable}</p>}
     <div className="assignments-actions">{item.transferWindow&&<button type="button" className="button button-outline" disabled={!!draft||!!pending||!!selected||busy} onClick={()=>model.choose(item,'TRANSFER')}>{copy.transfer}</button>}{item.canCancel&&<button type="button" className="button button-outline" disabled={!!draft||!!pending||!!selected||busy} onClick={()=>model.choose(item,'CANCEL')}>{copy.cancelMissed}</button>}</div>
    </>}
    {draft?.item.id===item.id&&<section className={draft.confirm?'assignments-transfer-confirm':'assignments-transfer'}><h4 tabIndex={-1} ref={decisionHeading}>{draft.kind==='CANCEL'?copy.cancelMissed:copy.transfer} · {copy.occurrence} №{item.slotNo}</h4>
     <p>{copy.nominalDate}: {item.nominalPlannedDate} · {copy.previousDate}: {item.plannedDate}</p>
     <p>{draft.kind==='CANCEL'?copy.cancelWarning:copy.transferWarning}</p>
     {draft.kind==='TRANSFER'&&item.transferWindow&&<div className="assignments-transfer-form">
      <label className="assignments-field">{copy.newDate}<input type="date" required min={item.transferWindow.earliestDate} max={item.transferWindow.latestDate} value={draft.plannedDate} disabled={draft.confirm||busy} onChange={e=>model.changeDate(e.target.value)}/></label>
      <p className="assignments-muted">{copy.transferWindow}: {item.transferWindow.earliestDate} – {item.transferWindow.latestDate}</p>
     </div>}
     <div className="assignments-actions">{draft.confirm?<><button type="button" className="button button-outline" disabled={busy} onClick={draft.kind==='TRANSFER'?model.edit:model.back}>{copy.back}</button><button type="button" className="button button-gold" disabled={busy||!model.validDate} onClick={model.submit}>{busy?copy.busy:draft.kind==='CANCEL'?copy.confirmCancel:copy.confirmTransfer}</button></>:<><button type="button" className="button button-outline" onClick={model.back}>{copy.back}</button><button type="button" className="button button-gold" disabled={!model.validDate} onClick={model.review}>{copy.transfer}</button></>}</div>
    </section>}
   </OccurrenceRow>)}</ul>{!data.finishedAt&&schedule.mode==='afterCompletion'&&data.items.length<data.total&&<p className="assignments-muted">{copy.seriesWait}</p>}<button type="button" className="button button-outline" disabled={busy||!!draft||!!pending} onClick={model.refresh}>{copy.refresh}</button></>}
 </section>
}
