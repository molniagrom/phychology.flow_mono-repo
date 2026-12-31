import {useLayoutEffect,useRef} from 'react'
import type {Language} from '@/shared/i18n'
import type {StageTransitionContext,StageTransitionReceipt} from '@/entities/stage-transition/model/schemas'
import type {RecommendationSource,TransitionPreview} from '@/entities/stage-transition/model/recommendationSchemas'
import type {CatalogVM,TransitionDraftRow,TransitionDraftField} from '../model/recommendationDraft'
import {stageTransitionCopy} from '../model/copy'
import {recommendationCopy} from '../model/recommendationCopy'
import {TransitionRecommendations,TransitionDecisionReview} from './TransitionRecommendations'
import './stageTransition.css'

type Props={
 language:Language
 cardNumber:number
 state:'loading'|'ready'|'previewing'|'review'|'committing'|'uncertain'|'error'|'success'|'retired'
 context:StageTransitionContext|null
 targetStageId:string
 receipt:StageTransitionReceipt|null
 error:'load'|'conflict'|'invalid'|'uncertain'|null
 checked:boolean
 recommendations:RecommendationSource[]
 recommendationState:'idle'|'loading'|'ready'|'error'
 rows:TransitionDraftRow[]
 catalog:CatalogVM
 onSelectRecommendation:(source:RecommendationSource,selected:boolean)=>void
 onRemoveRow:(id:string)=>void
 onChangeRow:(id:string,field:TransitionDraftField,value:string)=>void
 onReloadRecommendations:()=>void
 canPreview:boolean
 preview:TransitionPreview|null
 resolutions:Record<string,'CONTINUE'|'FINISH_AND_NEW'>
 onResolution:(id:string,action:'CONTINUE'|'FINISH_AND_NEW')=>void
 canConfirm:boolean
 receiptActions:{created:number;continued:number;finished:number}|null
 onTargetChange:(id:string)=>void
 onReview:()=>void
 onBack:()=>void
 onConfirm:()=>void
 onCheck:()=>void
 onRetry:()=>void
 onClose:()=>void
}
export function StageTransitionView({language,cardNumber,state,context,targetStageId,receipt,error,checked,onTargetChange,onReview,onBack,onConfirm,onCheck,onRetry,onClose,recommendations,recommendationState,rows,catalog,onSelectRecommendation,onRemoveRow,onChangeRow,onReloadRecommendations,canPreview,preview,resolutions,onResolution,canConfirm,receiptActions}:Props){
 const copy=stageTransitionCopy[language],recCopy=recommendationCopy[language]
 const heading=useRef<HTMLHeadingElement>(null)
 const reviewHeading=useRef<HTMLHeadingElement>(null)
 const outcomeHeading=useRef<HTMLHeadingElement>(null)
 useLayoutEffect(()=>{
  if(state==='review')reviewHeading.current?.focus()
  else if(state==='success'||state==='uncertain'||state==='error')outcomeHeading.current?.focus()
  else if(state==='ready'||state==='loading')heading.current?.focus()
 },[state])
 const busy=state==='loading'||state==='previewing'||state==='committing'
 const safeContext=state!=='retired'&&context
 const stageName=(id:string)=>safeContext?safeContext.stages.find(stage=>stage.id===id)?.title??copy.stageUnavailable:copy.stageUnavailable
 const current=!!safeContext&&safeContext.stages.find(stage=>stage.id===safeContext.currentStageId)
 const candidates=safeContext?safeContext.stages.filter(stage=>stage.id!==safeContext.currentStageId):[]
 const target=candidates.find(stage=>stage.id===targetStageId)
 const transition=state==='success'?receipt:null
 const showClose=state!=='uncertain'
 return <section className="stage-transition" aria-labelledby="stage-transition-title" aria-busy={busy}>
  <div className="stage-transition-heading">
   <h2 id="stage-transition-title" ref={heading} tabIndex={-1}>{copy.title}{safeContext&&state!=='loading'?' · '+copy.card+cardNumber:''}</h2>
   {showClose&&<button type="button" className="button button-outline" onClick={onClose} disabled={state==='committing'||state==='previewing'}>{copy.close}</button>}
  </div>
  {state==='retired'?<><p role="status" className="stage-transition-status">{copy.retired}</p><div className="stage-transition-actions"><button type="button" className="button button-outline" onClick={onCheck}>{copy.reloadCard}</button></div></>:<>
   {state==='loading'&&<p role="status" className="stage-transition-status">{copy.loading}</p>}
   {state==='ready'&&safeContext&&current&&<div className="stage-transition-panel">
    <dl className="stage-transition-meta"><div><dt>{copy.current}</dt><dd>{current.title}</dd></div></dl>
    {candidates.length>0?<form className="stage-transition-form" onSubmit={event=>{event.preventDefault();if(target&&canPreview)onReview()}}>
     <label className="stage-transition-field">{copy.choose}
      <select required value={target?.id??''} onChange={event=>onTargetChange(event.currentTarget.value)}>
       <option value="">{copy.choosePlaceholder}</option>
       {candidates.map(stage=><option value={stage.id} key={stage.id}>{stage.title}</option>)}
      </select>
     </label>
     {target&&<p className="stage-transition-muted">{copy.target}: {target.title}</p>}
     <p className="stage-transition-muted">{copy.previousResults}</p>
     {target&&<TransitionRecommendations language={language} recommendations={recommendations} recommendationState={recommendationState} rows={rows} catalog={catalog} onSelectRecommendation={onSelectRecommendation} onRemoveRow={onRemoveRow} onChangeRow={onChangeRow} onReloadRecommendations={onReloadRecommendations}/>}
     {error&&recommendationState==='ready'&&<p role="alert" className="stage-transition-error">{error==='invalid'?recCopy.invalid:recCopy.error}</p>}
     <div className="stage-transition-actions"><button type="submit" className="button button-gold" disabled={!target||!canPreview}>{copy.review}</button></div>
    </form>:<p className="stage-transition-muted">{copy.noOtherStages}</p>}
   </div>}
   {state==='previewing'&&<p role="status" className="stage-transition-status">{recCopy.pending}</p>}
   {state==='committing'&&(!current||!target)&&<p role="status" className="stage-transition-status">{copy.committing}</p>}
   {(state==='review'||state==='committing')&&current&&target&&<div className="stage-transition-review">
    <h3 ref={reviewHeading} tabIndex={-1}>{copy.reviewTitle}</h3>
    <dl className="stage-transition-direction">
     <div><dt>{copy.current}</dt><dd>{current.title}</dd></div>
     <div><dt>{copy.target}</dt><dd>{target.title}</dd></div>
    </dl>
    <p className="stage-transition-muted">{copy.reviewNote}</p>
    <p className="stage-transition-muted">{copy.previousResults}</p>
    {preview&&<TransitionDecisionReview language={language} preview={preview} rows={rows} resolutions={resolutions} onResolution={onResolution} disabled={state==='committing'}/>}
    <div className="stage-transition-actions">
     <button type="button" className="button button-outline" disabled={state==='committing'} onClick={onBack}>{copy.back}</button>
     <button type="button" className="button button-gold" disabled={state==='committing'||!canConfirm} onClick={onConfirm}>{state==='committing'?copy.committing:preview?.items.length?recCopy.confirmActions:copy.confirm}</button>
    </div>
   </div>}
   {state==='uncertain'&&<div className="stage-transition-panel">
    <h3 ref={outcomeHeading} tabIndex={-1}>{copy.uncertainTitle}</h3>
    <p role="alert" className="stage-transition-error">{copy.uncertain}</p>
    {checked&&<p role="status" className="stage-transition-status">{copy.checked}</p>}
    {checked&&current&&<dl className="stage-transition-meta"><div><dt>{copy.current}</dt><dd>{current.title}</dd></div></dl>}
    <div className="stage-transition-actions">
     <button type="button" className="button button-outline" onClick={onCheck}>{copy.check}</button>
     <button type="button" className="button button-gold" disabled={!checked} onClick={onRetry}>{copy.retrySame}</button>
     <button type="button" className="button button-outline" disabled={!checked} onClick={onClose}>{copy.closeUncertain}</button>
    </div>
   </div>}
   {state==='error'&&<div className="stage-transition-panel">
    <h3 ref={outcomeHeading} tabIndex={-1}>{copy.errorTitle}</h3>
    <p role="alert" className="stage-transition-error">{error==='conflict'?copy.conflict:error==='invalid'?copy.invalid:copy.loadError}</p>
    <div className="stage-transition-actions"><button type="button" className="button button-outline" onClick={onCheck}>{copy.reload}</button></div>
   </div>}
   {state==='success'&&transition&&<div className="stage-transition-receipt">
    <h3 ref={outcomeHeading} tabIndex={-1}>{copy.successTitle}</h3>
    <dl className="stage-transition-direction">
     <div><dt>{copy.old}</dt><dd>{stageName(transition.fromStageId)}</dd></div>
     <div><dt>{copy.target}</dt><dd>{stageName(transition.toStageId)}</dd></div>
    </dl>
    <dl className="stage-transition-meta">
     <div><dt>{copy.changedAt}</dt><dd><time dateTime={transition.changedAt}>{new Intl.DateTimeFormat(language,{dateStyle:'medium',timeStyle:'short'}).format(new Date(transition.changedAt))}</time></dd></div>
     {current&&<div><dt>{copy.current}</dt><dd>{current.title}</dd></div>}
    </dl>
    <p className="stage-transition-muted" role="status">{copy.successNote}</p>
    {receiptActions&&<dl className="stage-transition-meta">
     <div><dt>{recCopy.created}</dt><dd>{receiptActions.created}</dd></div>
     <div><dt>{recCopy.continued}</dt><dd>{receiptActions.continued}</dd></div>
     <div><dt>{recCopy.finished}</dt><dd>{receiptActions.finished}</dd></div>
    </dl>}
   </div>}
  </>}
 </section>
}
