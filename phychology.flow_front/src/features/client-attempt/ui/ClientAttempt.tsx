import {useId,useLayoutEffect,useRef} from 'react'
import type {BuiltInAssignmentContent} from '@/entities/assignment'
import type {OccurrenceRef} from '@/entities/occurrence'
import type {Language} from '@/shared/i18n'
import {attemptCopy} from '../copy'
import {useClientAttempt} from '../model/useClientAttempt'
import {AttemptResult} from './AttemptResult'
import './clientAttempt.css'

export function ClientAttempt({actorId,membershipId,assignmentId,content,language,occurrence,onExit,accessBoundary}:{actorId:string;membershipId:string;assignmentId:string;content:BuiltInAssignmentContent;language:Language;occurrence?:OccurrenceRef;onExit:()=>void;accessBoundary:()=>void}){
 const copy=attemptCopy[language],model=useClientAttempt({actorId,membershipId,assignmentId,content,occurrence,accessBoundary}),heading=useRef<HTMLHeadingElement>(null),questionHeading=useRef<HTMLHeadingElement>(null),id=useId()
 const q=content.questions[model.position],value=q?model.fields[q.id]??'':''
 useLayoutEffect(()=>{if(model.state==='ready'&&model.attempt?.status==='DRAFT'&&!model.review&&!model.confirm)questionHeading.current?.focus();else heading.current?.focus()},[model.position,model.review,model.confirm,model.state,model.attempt?.status])
 const {attempt,busy,error,pending,checked,conflictLatest,review,confirm,dirty,fieldsDisabled}=model
 const errorText=error==='uncertain'?copy.uncertainty:error==='conflict'?copy.conflict:error==='incomplete'?copy.incomplete:error==='invalid'?copy.invalidDraft:error==='too-large'?copy.tooLarge:error==='unavailable'?copy.unavailable:copy.error
 function exit(){if(model.requestExit())onExit()}
 async function saveExit(){if(await model.saveDraft(true))onExit()}
 const draft=attempt?.status==='DRAFT',complete=attempt?.status==='SUBMITTED'
 return <section className="client-attempt">
  <div className="client-attempt-heading"><h4 tabIndex={-1} ref={heading}>{complete?copy.completed:confirm?copy.confirmTitle:review?copy.reviewTitle:copy.title}</h4></div>
  {occurrence&&<p className="client-attempt-status">{copy.occurrence} №{occurrence.slotNo}</p>}
  <p className="client-attempt-warning">{copy.warning}</p>
  {model.state==='retired'?<p role="status" className="client-attempt-status">{copy.auth}</p>:<>
   {error&&<p className="client-attempt-error" role="alert">{errorText}</p>}
   {(model.state==='loading'||busy==='read')&&<p role="status" className="client-attempt-status">{copy.loading}</p>}
   {model.state==='loading'&&!attempt&&<button className="button button-outline" type="button" onClick={onExit}>{occurrence?copy.backOccurrences:copy.back}</button>}
   {model.state==='error'&&<div className="client-attempt-actions">{error!=='unavailable'&&<button type="button" className="button button-outline" disabled={!!busy} onClick={model.reload}>{copy.retry}</button>}<button type="button" className="button button-outline" onClick={onExit}>{occurrence?copy.backOccurrences:copy.back}</button></div>}
   {model.state==='ready'&&!attempt&&!pending&&<><p className="client-attempt-muted">{copy.intro}</p>{content.instructions&&<p>{content.instructions}</p>}<div className="client-attempt-actions"><button type="button" className="button button-gold" disabled={!!busy} onClick={model.start}>{copy.start}</button><button type="button" className="button button-outline" disabled={!!busy} onClick={onExit}>{occurrence?copy.backOccurrences:copy.back}</button></div></>}
   {complete&&<><p role="status" className="client-attempt-status">{copy.progress}: 1 / 1</p><p>{copy.completionHint}</p><p>{copy.completedAt}: <time dateTime={attempt.submittedAt}>{new Intl.DateTimeFormat(language,{dateStyle:'medium',timeStyle:'short'}).format(new Date(attempt.submittedAt))}</time></p>
    <AttemptResult scope={{role:'CLIENT',actorId,membershipId,assignmentId,occurrenceId:occurrence?.occurrenceId}} slotNo={occurrence?.slotNo} language={language} accessBoundary={accessBoundary}/>
    <button type="button" className="button button-outline" onClick={onExit}>{occurrence?copy.backOccurrences:copy.back}</button></>}
   {draft&&model.state==='ready'&&<>
    <p className="client-attempt-muted">{copy.intro} {copy.resumeHint} {copy.exitHint}</p>
    <div className="client-attempt-progress"><p>{copy.position} {model.position+1} / {content.questions.length}</p><p>{copy.answered}: {model.answered} / {content.questions.length}</p><p>{copy.progress}: 0 / 1</p></div>
    {!error&&!pending&&!conflictLatest&&<p role="status" className="client-attempt-status">{busy==='save'?copy.saving:busy==='submit'?copy.submitting:dirty?copy.unsaved:copy.saved}</p>}
    {!review&&q&&<div className="client-attempt-question">
     {content.instructions&&<p className="client-attempt-muted">{content.instructions}</p>}
     <h5 className="client-attempt-question-heading" id={id+'-question'} ref={questionHeading} tabIndex={-1}>{q.prompt} · {q.required?copy.required:copy.optional}</h5>
     {q.type==='TEXT'?<div className="client-attempt-field"><label htmlFor={id+'-answer'}>{copy.text}</label><textarea id={id+'-answer'} autoComplete="off" rows={4} maxLength={2000} aria-describedby={id+'-question'} value={value} disabled={fieldsDisabled} onChange={e=>model.edit(q.id,e.target.value)}/></div>:
      q.type==='NUMBER'?<div className="client-attempt-field"><label htmlFor={id+'-number'}>{copy.number}</label><input id={id+'-number'} autoComplete="off" type="number" step="any" min={q.min??-1000000} max={q.max??1000000} value={value} aria-describedby={id+'-question'} disabled={fieldsDisabled} onChange={e=>model.edit(q.id,e.target.value)}/><span className="client-attempt-muted">{q.min!==null?copy.min+': '+q.min:''}{q.min!==null&&q.max!==null?' · ':''}{q.max!==null?copy.max+': '+q.max:''}</span></div>:
      <fieldset className="client-attempt-choice" disabled={fieldsDisabled} aria-describedby={id+'-question'}><legend>{copy.choose}</legend>{q.options.map((option,index)=><label key={index}><input autoComplete="off" type="radio" name={id+'-answer'} checked={value===String(index)} value={index} onChange={()=>model.edit(q.id,String(index))}/>{option}</label>)}</fieldset>}
     {model.invalid.includes(q.id)&&<p role="alert" className="client-attempt-error">{copy.invalid}</p>}
     <div className="client-attempt-navigation"><button className="button button-outline" type="button" disabled={fieldsDisabled||!!busy||model.position===0} onClick={()=>model.move(model.position-1)}>{copy.previous}</button>
      <button className="button button-outline" type="button" disabled={fieldsDisabled||!!busy} onClick={model.skipCurrent}>{copy.skip}</button>
      {model.position<content.questions.length-1?<button className="button button-gold" type="button" disabled={fieldsDisabled||!!busy} onClick={()=>model.move(model.position+1)}>{copy.next}</button>:<button className="button button-gold" type="button" disabled={fieldsDisabled||!!busy} onClick={model.openReview}>{copy.review}</button>}
     </div>
    </div>}
    {review&&!confirm&&<div className="client-attempt-review"><p>{copy.reviewHint}</p>
     {model.missingRequired.length?<><p className="client-attempt-error">{copy.missing}</p><ul>{model.missingRequired.map(questionId=>{const index=content.questions.findIndex(x=>x.id===questionId);return <li key={questionId}><button type="button" className="button button-outline" disabled={fieldsDisabled||!!busy} onClick={()=>model.move(index)}>{copy.returnQuestion} {index+1}</button> <span>{content.questions[index].prompt}</span></li>})}</ul></>:<p>{copy.allRequired}</p>}
     <div className="client-attempt-actions"><button type="button" className="button button-outline" onClick={()=>model.move(model.position)} disabled={fieldsDisabled||!!busy}>{copy.previous}</button><button type="button" className="button button-gold" disabled={!model.canSubmit} onClick={model.requestSubmit}>{copy.confirm}</button></div>
    </div>}
    {confirm&&<div className="client-attempt-confirm" role="group" aria-label={copy.confirmTitle}><p>{copy.confirmHint}</p><div className="client-attempt-actions"><button type="button" className="button button-outline" disabled={!!busy} onClick={model.cancelConfirmation}>{copy.cancel}</button><button type="button" className="button button-gold" disabled={!!busy||dirty||!!model.missingRequired.length||!!model.invalid.length} onClick={model.submit}>{copy.confirmSend}</button></div></div>}
    {!confirm&&<div className="client-attempt-actions"><button type="button" className="button button-outline" disabled={fieldsDisabled||!!busy} onClick={()=>void model.saveDraft()}>{copy.save}</button><button type="button" className="button button-outline" disabled={fieldsDisabled||!!busy} onClick={()=>void saveExit()}>{copy.saveExit}</button><button type="button" className="button button-outline" disabled={!!busy} onClick={exit}>{occurrence?copy.backOccurrences:copy.back}</button></div>}
   </>}
   {(pending||error==='conflict')&&<div className="client-attempt-actions"><button className="button button-outline" type="button" disabled={!!busy} onClick={model.reload}>{pending?copy.check:copy.compare}</button>{pending&&<button className="button button-gold" type="button" disabled={!!busy||!checked} onClick={model.replay}>{copy.retrySame}</button>}{pending&&!attempt&&<button className="button button-outline" type="button" disabled={!!busy} onClick={exit}>{occurrence?copy.backOccurrences:copy.back}</button>}</div>}
   {conflictLatest&&<div className="client-attempt-confirm"><p>{copy.reapplyHint}</p><div className="client-attempt-actions"><button type="button" className="button button-outline" disabled={!!busy} onClick={model.useLatest}>{copy.useLatest}</button><button type="button" className="button button-gold" disabled={!!busy} onClick={model.reapply}>{copy.reapply}</button></div></div>}
   {model.exitConfirm&&<div className="client-attempt-confirm" role="group" aria-label={copy.lostExit}><p>{copy.lostExit}</p><div className="client-attempt-actions"><button type="button" className="button button-outline" onClick={model.cancelExit}>{copy.cancel}</button><button type="button" className="button button-outline" onClick={onExit}>{copy.leave}</button></div></div>}
  </>}
 </section>
}
