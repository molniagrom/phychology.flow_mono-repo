import {useLayoutEffect,useRef,useState} from 'react'
import type {Language} from '@/shared/i18n'
import {intakeAnswersSchema,isIntakeComplete,type ClientIntake,type OwnerIntake,type IntakeAnswers} from '@/entities/intake'
import {intakeCopy,type IntakeCopy} from '../model/copy'
import './intake.css'

type Props={
 language:Language
 role:'CLIENT'|'PSYCHOLOGIST'
 state:'loading'|'retired'|'error'|'ready'
 data:ClientIntake|OwnerIntake|null
 answers:IntakeAnswers|null
 position:number
 busy:boolean
 dirty:boolean
 feedback:'saving'|'saved'|'error'|'conflict'|'uncertain'|null
 onAnswer:(answers:IntakeAnswers)=>void
 onPosition:(position:number)=>void
 onSave:()=>void
 onSubmit:()=>void
 onReload:()=>void
 onClose:()=>void
}
type EditableProps=Omit<Props,'role'|'state'|'data'|'answers'>&{data:ClientIntake;answers:IntakeAnswers}

function AnswerText({value,copy,allowNa=false}:{value:string|number|null;copy:IntakeCopy;allowNa?:boolean}){
 return <p className="intake-answer-value">{value===null||value===''?copy.empty:allowNa&&value==='NOT_APPLICABLE'?copy.naValue:typeof value==='number'?value+'%':value}</p>
}
function AnswerSummary({answers,copy,edit,disabled=false}:{answers:IntakeAnswers;copy:IntakeCopy;edit?:(position:number)=>void;disabled?:boolean}){
 const values=[answers.q1,answers.q2,answers.q3,answers.q4,answers.q5,answers.q6,answers.q7] as const
 return <ol className="intake-summary">
  {copy.prompts.map((prompt,index)=><li key={index} className="intake-summary-row">
   <h3>{index+1}. {prompt}</h3>
   {index===7?<ol className="intake-principles">{answers.q8.map((value,i)=><li key={i}><span className="intake-muted">{copy.principle} {i+1}</span><AnswerText value={value} copy={copy}/></li>)}</ol>:<AnswerText value={values[index]??null} copy={copy} allowNa={index===3||index===4}/>}
   {edit&&<div className="intake-actions"><button type="button" className="button button-outline" disabled={disabled} aria-label={copy.edit+': '+copy.question+' '+(index+1)} onClick={()=>edit(index+1)}>{copy.edit}</button></div>}
  </li>)}
 </ol>
}
function TextEntry({label,value,change,copy,disabled}:{label:string;value:string|null;change:(value:string|null)=>void;copy:IntakeCopy;disabled:boolean}){
 return <label className="intake-field">
  <span>{label}</span>
  <textarea autoComplete="off" spellCheck={false} autoCorrect="off" autoCapitalize="off" maxLength={500} rows={4} value={value??''} readOnly={disabled} onChange={event=>change(event.currentTarget.value===''?null:event.currentTarget.value)}/>
  <span className="intake-muted">{(value??'').length} / 500 {copy.chars}</span>
 </label>
}
function PercentEntry({value,change,copy,disabled,unavailable}:{value:number|null;change:(value:number|null)=>void;copy:IntakeCopy;disabled:boolean;unavailable:boolean}){
 const [invalid,setInvalid]=useState(false)
 return <label className="intake-field">
  <span>{copy.percent}</span>
  <div className="intake-percent"><input type="number" inputMode="numeric" autoComplete="off" min={0} max={100} step={1} value={value??''} readOnly={disabled} disabled={unavailable} aria-invalid={invalid||undefined} onChange={event=>{
   const raw=event.currentTarget.value
   if(raw===''){setInvalid(event.currentTarget.validity.badInput);change(null);return}
   const next=event.currentTarget.valueAsNumber
   if(!Number.isInteger(next)||next<0||next>100){setInvalid(true);change(null);return}
   setInvalid(false);change(next)
  }}/><span aria-hidden="true">%</span></div>
  {invalid&&<span role="alert" className="intake-error">{copy.invalidPercent}</span>}
 </label>
}
function QuestionEntry({position,answers,copy,disabled,onAnswer}:{position:number;answers:IntakeAnswers;copy:IntakeCopy;disabled:boolean;onAnswer:(value:IntakeAnswers)=>void}){
 const na=answers.q4==='NOT_APPLICABLE'
 const value=position===2?answers.q2:position===3?answers.q3:position===4?answers.q4:position===5?answers.q5:answers.q6
 return <div className="intake-fields">
  {(position===1||position===7||position===8)&&<p className="intake-notice">{copy.privacyInput}</p>}
  {(position===1||position===2)&&<div className="intake-example"><strong>{copy.exampleLabel}</strong><p>{copy.innerExample}</p></div>}
  {position>=2&&position<=6&&<p className="intake-muted">{copy.percentExample}</p>}
  {position===1&&<TextEntry label={copy.answer} value={answers.q1} change={q1=>onAnswer({...answers,q1})} copy={copy} disabled={disabled}/>}
  {(position===4||position===5)&&<div className="intake-fields">
   <label className="intake-check"><input type="checkbox" checked={na} disabled={disabled} onChange={event=>{
    const next=event.currentTarget.checked?'NOT_APPLICABLE':null
    onAnswer({...answers,q4:next,q5:next})
   }}/><span>{copy.na}</span></label>
   <p className="intake-muted">{copy.naNote}</p>
  </div>}
  {position>=2&&position<=6&&<PercentEntry key={position+':'+na} value={typeof value==='number'?value:null} change={next=>{
   if(position===2)onAnswer({...answers,q2:next})
   else if(position===3)onAnswer({...answers,q3:next})
   else if(position===4)onAnswer({...answers,q4:next})
   else if(position===5)onAnswer({...answers,q5:next})
   else onAnswer({...answers,q6:next})
  }} copy={copy} disabled={disabled} unavailable={(position===4||position===5)&&na}/>}
  {position===7&&<>
   <div className="intake-example"><strong>{copy.exampleLabel}</strong><p>{copy.stepExample}</p></div>
   <TextEntry label={copy.answer} value={answers.q7} change={q7=>onAnswer({...answers,q7})} copy={copy} disabled={disabled}/>
   <p className="intake-muted">{copy.aliasNote}</p>
  </>}
  {position===8&&<>
   <div className="intake-example"><strong>{copy.exampleLabel}</strong><ol>{copy.biblicalExamples.map(example=><li key={example}>{example}</li>)}</ol></div>
   {answers.q8.map((value,i)=><TextEntry key={i} label={copy.principle+' '+(i+1)} value={value} change={next=>{const q8:[string|null,string|null,string|null]=[...answers.q8];q8[i]=next;onAnswer({...answers,q8})}} copy={copy} disabled={disabled}/>)}
  </>}
 </div>
}
function Submitted({data,copy,language}:{data:ClientIntake|OwnerIntake;copy:IntakeCopy;language:Language}){
 return <div className="intake-panel">
  <h3>{copy.submitted}</h3>
  {data.submittedAt&&<p className="intake-muted">{copy.submittedAt}: <time dateTime={data.submittedAt}>{new Intl.DateTimeFormat(language,{dateStyle:'medium',timeStyle:'short'}).format(new Date(data.submittedAt))}</time></p>}
  <p className="intake-muted">{copy.submittedNote}</p>
  {data.answers&&<AnswerSummary answers={data.answers} copy={copy}/>}
 </div>
}
function EditableIntake({language,data,answers,position,busy,dirty,feedback,onAnswer,onPosition,onSave,onSubmit,onReload,onClose}:EditableProps){
 const copy=intakeCopy[language]
 const [mode,setMode]=useState<'question'|'review'|'confirm'|'leave'>('question')
 const [previousMode,setPreviousMode]=useState<'question'|'review'|'confirm'>('question')
 const heading=useRef<HTMLHeadingElement>(null)
 const blocked=feedback==='conflict'||feedback==='uncertain'
 const disabled=busy||blocked
 const valid=intakeAnswersSchema.safeParse(answers).success
 const complete=isIntakeComplete(answers)
 const canSubmit=complete&&valid&&!dirty&&!disabled&&data.status==='DRAFT'
 useLayoutEffect(()=>{heading.current?.focus()},[position,mode])
 function close(){
  if(busy)return
  if(dirty||blocked){setPreviousMode(mode==='leave'?'question':mode);setMode('leave')}
  else onClose()
 }
 function edit(next:number){if(disabled)return;onPosition(next);setMode('question')}
 const message=feedback==='saving'?copy.saving:feedback==='saved'?copy.saved:feedback==='conflict'?copy.conflict:feedback==='uncertain'?copy.uncertain:feedback==='error'?copy.feedbackError:null
 return <>
  <div className="intake-heading"><h2>{copy.title}</h2><button type="button" className="button button-outline" disabled={busy} onClick={close}>{data.status==='NOT_STARTED'&&!dirty?copy.later:copy.close}</button></div>
  <p className="intake-muted">{copy.intro}</p>
  <p className="intake-notice">{copy.privacy}</p>
  {message&&<p className={feedback==='conflict'||feedback==='uncertain'||feedback==='error'?'intake-error':'intake-status'} role={feedback==='conflict'||feedback==='uncertain'||feedback==='error'?'alert':'status'}>{message}</p>}
  {blocked&&<div className="intake-panel"><p className="intake-muted">{copy.reloadNote}</p><div className="intake-actions"><button type="button" className="button button-outline" disabled={busy} onClick={onReload}>{copy.reload}</button></div></div>}
  {!valid&&<p role="alert" className="intake-error">{copy.invalidAnswers}</p>}
  {mode==='leave'?<div className="intake-panel">
   <h3 tabIndex={-1} ref={heading}>{copy.leaveTitle}</h3><p>{copy.leaveNote}</p>{blocked&&<p className="intake-notice">{copy.leaveUncertain}</p>}
   <div className="intake-actions"><button type="button" className="button button-outline" disabled={busy} onClick={()=>setMode(previousMode)}>{copy.keepEditing}</button><button type="button" className="button button-gold" disabled={busy} onClick={onClose}>{copy.leave}</button></div>
  </div>:mode==='question'?<div className="intake-panel" aria-busy={busy}>
   <div className="intake-step"><span>{copy.question} {position} {copy.of} 8</span><span aria-hidden="true">{position}/8</span></div>
   <h3 className="intake-question" tabIndex={-1} ref={heading}>{copy.prompts[position-1]}</h3>
   <QuestionEntry key={position} position={position} answers={answers} copy={copy} disabled={disabled} onAnswer={onAnswer}/>
   <div className="intake-actions">
    <button type="button" className="button button-outline" disabled={disabled||position<=1} onClick={()=>onPosition(position-1)}>{copy.previous}</button>
    {position<8?<button type="button" className="button button-gold" disabled={disabled} onClick={()=>onPosition(position+1)}>{copy.next}</button>:<button type="button" className="button button-gold" disabled={disabled} onClick={()=>setMode('review')}>{copy.review}</button>}
   </div>
  </div>:<div className="intake-panel" aria-busy={busy}>
   <h3 tabIndex={-1} ref={heading}>{mode==='confirm'?copy.confirmTitle:copy.review}</h3>
   {mode==='review'?<AnswerSummary answers={answers} copy={copy} edit={edit} disabled={disabled}/>:<p className="intake-notice">{copy.confirmNote}</p>}
   {!complete&&<p className="intake-notice">{copy.incomplete}</p>}
   {complete&&(dirty||busy)&&<p className="intake-muted">{copy.saveFirst}</p>}
   <div className="intake-actions">
    <button type="button" className="button button-outline" disabled={busy} onClick={()=>setMode(mode==='confirm'?'review':'question')}>{copy.backReview}</button>
    {mode==='review'?<button type="button" className="button button-gold" disabled={!canSubmit} onClick={()=>setMode('confirm')}>{copy.submit}</button>:<button type="button" className="button button-gold" disabled={!canSubmit} onClick={onSubmit}>{copy.confirmSubmit}</button>}
   </div>
  </div>}
  {mode!=='leave'&&<div className="intake-actions"><button type="button" className="button button-outline" disabled={disabled||!dirty||!valid} onClick={onSave}>{busy?copy.saving:copy.save}</button></div>}
 </>
}

export function IntakeView(props:Props){
 const {language,role,state,data,answers,onReload,onClose}=props
 const copy=intakeCopy[language],heading=useRef<HTMLHeadingElement>(null)
 useLayoutEffect(()=>{if(state!=='ready'||role==='PSYCHOLOGIST'||data?.status==='SUBMITTED')heading.current?.focus()},[state,role,data?.status])
 const editable=state==='ready'&&role==='CLIENT'&&data&&'revision' in data&&data.status!=='SUBMITTED'&&answers
 return <section className="intake-workspace" aria-label={copy.title}>
  {editable?<EditableIntake {...props} data={data} answers={answers}/>:<>
   <div className="intake-heading"><h2 tabIndex={-1} ref={heading}>{copy.title}</h2><button type="button" className="button button-outline" onClick={onClose}>{copy.close}</button></div>
   {state==='loading'&&<p role="status" className="intake-status">{copy.loading}</p>}
   {(state==='retired'||state==='error')&&<div className="intake-panel">
    <p role={state==='error'?'alert':'status'} className={state==='error'?'intake-error':'intake-status'}>{state==='error'?copy.loadError:copy.retired}</p>
    <div className="intake-actions"><button type="button" className="button button-outline" onClick={onReload}>{copy.reload}</button></div>
   </div>}
   {state==='ready'&&data?.status==='SUBMITTED'&&<Submitted data={data} copy={copy} language={language}/>}
   {state==='ready'&&role==='PSYCHOLOGIST'&&data&&data.status!=='SUBMITTED'&&<div className="intake-panel"><h3>{data.status==='DRAFT'?copy.ownerDraft:copy.ownerWaiting}</h3><p className="intake-muted">{copy.ownerWaitingNote}</p></div>}
  </>}
 </section>
}
