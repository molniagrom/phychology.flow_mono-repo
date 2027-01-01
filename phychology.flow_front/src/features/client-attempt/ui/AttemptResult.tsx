import {useId,useLayoutEffect,useRef} from 'react'
import type {Language} from '@/shared/i18n'
import type {ResultScope} from '../model/resultAccess'
import {useAttemptResult} from '../model/useAttemptResult'
import {resultCopy} from '../resultCopy'
import './clientAttempt.css'

type Props = {language:Language; scope:ResultScope; slotNo?:number; accessBoundary:()=>void}

export function AttemptResult(props:Props){
  const {scope} = props
  const owner = scope.role==='CLIENT'?scope.membershipId:scope.cardId+':'+scope.visibility
  const key = [scope.role,scope.actorId,owner,scope.assignmentId,scope.occurrenceId].join(':')
  return <ResultPanel key={key} {...props}/>
}

function ResultPanel({language,scope,slotNo,accessBoundary}:Props){
  const copy = resultCopy[language]
  const model = useAttemptResult(scope,accessBoundary)
  const {kind,result} = model
  const id = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const release = useRef<HTMLButtonElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const warning = useRef<HTMLParagraphElement>(null)
  const previous = useRef(kind)
  useLayoutEffect(()=>{
    if(kind===previous.current)return
    if(kind==='closed')trigger.current?.focus()
    else if(kind==='confirm')warning.current?.focus()
    else if(previous.current==='confirm'&&kind==='ready')release.current?.focus()
    else heading.current?.focus()
    previous.current=kind
  },[kind])
  const suffix = scope.role==='PSYCHOLOGIST'&&slotNo?' №'+slotNo:''
  if(kind==='closed')return <button type="button" className="button button-outline" ref={trigger}
    aria-label={copy.open+suffix} onClick={model.read}>{copy.open}</button>
  if(kind==='retired')return <p role="status">{copy.auth}</p>
  return <section className="attempt-result" aria-labelledby={id}>
    <h5 id={id} tabIndex={-1} ref={heading}>{copy.title}{suffix}</h5>
    {(kind==='loading'||kind==='releasing')&&<p role="status">{kind==='loading'?copy.loading:copy.releasing}</p>}
    {(kind==='error'||kind==='uncertain')&&<p className="attempt-result__error" role="alert">{kind==='error'?copy.error:copy.uncertain}</p>}
    {result?.status==='AWAITING_REVIEW'&&<p className="attempt-result__notice">{copy.awaiting}</p>}
    {result?.status==='UNSCORED'&&<p className="attempt-result__notice">{copy.unscored}</p>}
    {result?.status==='SCORED'&&<>
      <dl className="attempt-result__scales">{result.scales.map((scale,index)=><div key={scale.scaleId}>
        <dt>{copy.scale} {index+1} · {scale.aggregation==='PERCENT'?copy.percent:copy.sum}</dt>
        <dd>{scale.status==='INCOMPLETE'?copy.incomplete:scale.value+(scale.aggregation==='PERCENT'?' %':'')}</dd>
      </div>)}</dl>
      {'released' in result&&<p className="attempt-result__notice" role="status">
        {result.released?copy.released:model.canRelease?copy.private:copy.visible}
      </p>}
    </>}
    {kind==='confirm'?<div className="attempt-result__confirm" role="group" aria-labelledby={id+'-confirm'}>
      <p ref={warning} tabIndex={-1} id={id+'-confirm'}>{copy.confirmHint}</p>
      <div className="attempt-result__actions">
        <button type="button" className="button button-outline" onClick={model.cancel}>{copy.cancel}</button>
        <button type="button" className="button button-gold" onClick={model.release}>{copy.confirmRelease}</button>
      </div>
    </div>:<div className="attempt-result__actions">
      {model.canRelease&&<button type="button" ref={release} className="button button-gold" onClick={model.confirm}>{copy.release}</button>}
      {kind!=='loading'&&kind!=='releasing'&&<button type="button" className="button button-outline" onClick={model.read}>{kind==='error'?copy.retry:copy.refresh}</button>}
      <button type="button" className="button button-outline" disabled={kind==='releasing'} onClick={model.close}>{copy.close}</button>
    </div>}
  </section>
}
