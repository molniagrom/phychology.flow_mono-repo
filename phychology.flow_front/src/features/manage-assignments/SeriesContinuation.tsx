import {useId,useLayoutEffect,useRef} from 'react'
import type {Language} from '@/shared/i18n'
import {assignmentsCopy} from './copy'
import {continuationCopy} from './continuationCopy'
import {type ContinuationProps,useContinuation} from './model/useContinuation'
import './assignments.css'

type Props=ContinuationProps&{language:Language}

export function SeriesContinuation(props:Props){
  const {assignment,actorId}=props
  return <Editor key={[actorId,assignment.cardId,assignment.id,assignment.schedule.total].join(':')} {...props}/>
}

function Editor(props:Props){
  const {language,disabled}=props
  const copy=continuationCopy[language],a=assignmentsCopy[language]
  const model=useContinuation(props)
  const {kind,source,fields,review,remaining,busy,issue,schedule,visibility,completed,change}=model
  const id=useId(),heading=useRef<HTMLHeadingElement>(null)
  const extend=useRef<HTMLButtonElement>(null),fresh=useRef<HTMLButtonElement>(null)
  const previous=useRef(kind)
  useLayoutEffect(()=>{
    if(kind)heading.current?.focus()
    else if(previous.current)(previous.current==='EXTEND'?extend:fresh).current?.focus()
    previous.current=kind
  },[kind,review,issue])
  if(!source||!schedule)return null
  if(!kind)return <div role="group" aria-label={copy.title} className="assignments-actions">
    {remaining>0?<button type="button" className="button button-outline" ref={extend} disabled={disabled} onClick={()=>model.start('EXTEND')}>{copy.extend}</button>
      :<p className="assignments-muted">{copy.maxReached}</p>}
    <button type="button" className="button button-outline" ref={fresh} disabled={disabled} onClick={()=>model.start('NEW')}>{copy.startNew}</button>
  </div>
  const scored=source.templateKind==='SCORED'
  const title=kind==='EXTEND'?copy.extend:copy.startNew
  return <section className="series-continuation" aria-labelledby={id}>
    <h4 id={id} ref={heading} tabIndex={-1}>{review?copy.previewTitle+' · '+title:title}</h4>
    <p className="assignments-muted">{kind==='EXTEND'?copy.extendHint:copy.newHint}</p>
    {issue&&<p role="alert" className="assignments-error">{copy[issue]}</p>}
    {busy&&<p role="status">{review?copy.saving:copy.loading}</p>}
    {issue==='conflict'?<button type="button" className="button button-outline" onClick={model.close}>{a.refresh}</button>
      :review?<div className="series-continuation__preview">
        <dl className="assignments-meta">
          <div><dt>{copy.previousTotal}</dt><dd>{review.preview.previousTotal} / {review.preview.previousTotal}</dd></div>
          <div><dt>{copy.total}</dt><dd>{completed} / {review.preview.total}</dd></div>
          <div><dt>{copy.nextSlot}</dt><dd>№ {completed+1}</dd></div>
          <div><dt>{a.nextDate}</dt><dd><time dateTime={review.preview.nextPlannedDate}>{review.preview.nextPlannedDate}</time></dd></div>
          <div><dt>{a.nextOpen}</dt><dd><time dateTime={review.preview.nextOpensOn}>{review.preview.nextOpensOn}</time></dd></div>
          <div><dt>{a.timezone}</dt><dd>{schedule.timeZone}</dd></div>
          <div><dt>{a.scheduleMode}</dt><dd>{schedule.mode==='calendar'?a.calendar:a.afterCompletion}</dd></div>
          <div><dt>{a.interval}</dt><dd>{schedule.intervalDays}</dd></div>
          <div><dt>{a.early}</dt><dd>{schedule.earlyOpeningDays}</dd></div>
          {schedule.mode==='calendar'&&<div><dt>{a.missedPolicy}</dt><dd>{schedule.missedPolicy==='pause'?a.policyPause:a.policyContinue}</dd></div>}
          <div><dt>{a.visibility}</dt><dd>{visibility==='SCORES_ONLY'?a.scoresOnly:visibility==='FULL'?a.full:a.afterReview}</dd></div>
        </dl>
        <div className="assignments-actions">
          <button className="button button-gold" type="button" disabled={busy} onClick={()=>void model.submit()}>
            {issue==='uncertain'?copy.retry:kind==='EXTEND'?copy.confirmExtend:copy.confirmNew}
          </button>
          {issue!=='uncertain'&&<button className="button button-outline" type="button" disabled={busy} onClick={model.edit}>{copy.edit}</button>}
          <button className="button button-outline" type="button" disabled={busy} onClick={model.close}>{issue==='uncertain'?copy.abandon:copy.cancel}</button>
        </div>
      </div>:<form onSubmit={event=>{event.preventDefault();void model.submit()}}>
        <div className="series-continuation__fields">
          {kind==='EXTEND'?<label className="assignments-field">{copy.additional}
            <input type="number" min={1} max={remaining} value={fields.additional} required disabled={busy} onChange={e=>change('additional',e.target.value)}/>
          </label>:<>
            <label className="assignments-field">{a.totalOccurrences}
              <input type="number" min={2} max={60} value={fields.total} required disabled={busy} onChange={e=>change('total',e.target.value)}/>
            </label>
            <label className="assignments-field">{a.date}
              <input type="date" required value={fields.date} disabled={busy} onChange={e=>change('date',e.target.value)}/>
            </label>
            <label className="assignments-field">{a.timezone}
              <input required value={fields.timeZone} list={id+'-zones'} disabled={busy} onChange={e=>change('timeZone',e.target.value)}/>
              <datalist id={id+'-zones'}><option value="UTC"/><option value={source.schedule.timeZone}/></datalist>
              <span className="assignments-muted">{a.timezoneHint}</span>
            </label>
            <label className="assignments-field">{a.early}
              <input type="number" required min={0} max={30} value={fields.early} disabled={busy} onChange={e=>change('early',e.target.value)}/>
              <span className="assignments-muted">{a.earlyHint}</span>
            </label>
            <label className="assignments-field">{a.scheduleMode}
              <select value={fields.mode} required disabled={busy} onChange={e=>change('mode',e.target.value)}>
                <option value="">{a.chooseMode}</option><option value="calendar">{a.calendar}</option><option value="afterCompletion">{a.afterCompletion}</option>
              </select>
            </label>
            <label className="assignments-field">{a.interval}
              <input type="number" min={1} max={365} value={fields.interval} required disabled={busy} onChange={e=>change('interval',e.target.value)}/>
            </label>
            {fields.mode==='calendar'&&<label className="assignments-field">{a.missedPolicy}
              <select value={fields.missedPolicy} required disabled={busy} onChange={e=>change('missedPolicy',e.target.value)}>
                <option value="">{a.choosePolicy}</option><option value="continue">{a.policyContinue}</option><option value="pause">{a.policyPause}</option>
              </select>
              <span className="assignments-muted">{a.policyHint}</span>
            </label>}
            <label className="assignments-field">{a.visibility}
              <select required value={fields.visibility} disabled={busy} onChange={e=>change('visibility',e.target.value)}>
                <option value="">{a.chooseVisibility}</option>
                {scored?<option value="SCORES_ONLY">{a.scoresOnly}</option>:<option value="FULL">{a.full}</option>}
                <option value="AFTER_REVIEW">{a.afterReview}</option>
              </select>
              <span className="assignments-muted">{scored?a.scoredHint:a.visibilityHint}</span>
            </label>
          </>}
        </div>
        <div className="assignments-actions">
          <button type="submit" className="button button-gold" disabled={busy}>{copy.preview}</button>
          <button type="button" className="button button-outline" disabled={busy} onClick={model.close}>{copy.cancel}</button>
        </div>
      </form>}
  </section>
}
