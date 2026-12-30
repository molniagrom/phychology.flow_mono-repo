import {useLayoutEffect,useRef} from 'react'
import type {Language} from '@/shared/i18n'
import type {OccurrenceRef} from '@/entities/occurrence'
import type {ResultVisibility} from '@/entities/assignment'
import {AttemptResult} from './AttemptResult'
import {attemptCopy} from '../copy'
import {usePsychSubmittedAttempt} from '../model/usePsychSubmittedAttempt'
import './clientAttempt.css'

export function PsychSubmittedAttempt({actorId,cardId,assignmentId,visibility,language,occurrence,close,accessBoundary}:{actorId:string;cardId:string;assignmentId:string;visibility:ResultVisibility;language:Language;occurrence?:OccurrenceRef;close:()=>void;accessBoundary:()=>void}){
 const copy=attemptCopy[language],heading=useRef<HTMLHeadingElement>(null)
 const {state,refresh}=usePsychSubmittedAttempt({actorId,cardId,assignmentId,occurrence,accessBoundary})
 useLayoutEffect(()=>{heading.current?.focus()},[])
 const attempt=state.kind==='ready'?state.attempt:null
 return <section className="client-attempt">
  <div className="client-attempt-heading"><h4 tabIndex={-1} ref={heading}>{copy.psychTitle}</h4><button type="button" className="button button-outline" onClick={close}>{copy.psychClose}</button></div>
  {occurrence&&<p className="client-attempt-status">{copy.occurrence} №{occurrence.slotNo}</p>}
  <p className="client-attempt-muted">{copy.psychNotice}</p>
  {state.kind==='loading'&&<p role="status" className="client-attempt-status">{copy.loading}</p>}
  {state.kind==='retired'&&<p role="status" className="client-attempt-status">{copy.auth}</p>}
  {state.kind==='error'&&<p role="alert" className="client-attempt-error">{copy.error}</p>}
  {state.kind==='ready'&&!attempt&&<p>{copy.psychEmpty}</p>}
  {attempt&&<><p className="client-attempt-status">{copy.progress}: 1 / 1</p><p>{copy.completedAt}: <time dateTime={attempt.submittedAt}>{new Intl.DateTimeFormat(language,{dateStyle:'medium',timeStyle:'short'}).format(new Date(attempt.submittedAt))}</time></p>
   <AttemptResult scope={{role:'PSYCHOLOGIST',actorId,cardId,assignmentId,visibility,occurrenceId:occurrence?.occurrenceId}}
    slotNo={occurrence?.slotNo} language={language} accessBoundary={accessBoundary}/>
   <h5>{attempt.content.title}</h5>{attempt.content.instructions&&<p>{attempt.content.instructions}</p>}
   <ol className="client-attempt-review">{attempt.content.questions.map(q=>{const answer=attempt.answers.find(a=>a.questionId===q.id);const display=answer?.type==='SINGLE_CHOICE'&&q.type==='SINGLE_CHOICE'?q.options[answer.value]:answer?.value;return <li key={q.id} className="client-attempt-question"><strong>{q.prompt}</strong><p>{display===undefined?copy.noAnswer:String(display)}</p></li>})}</ol>
  </>}
  {state.kind!=='loading'&&state.kind!=='retired'&&<button type="button" className="button button-outline" onClick={refresh}>{copy.psychRefresh}</button>}
 </section>
}
