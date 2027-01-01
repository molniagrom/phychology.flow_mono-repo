import {useLayoutEffect,useRef,useState,type FormEvent} from 'react'
import {ASSIGNMENT_LIMIT} from '@/entities/assignment'
import {TEMPLATE_LIMIT} from '@/entities/test-template'
import type {Language} from '@/shared/i18n'
import {assignmentsCopy,type AssignmentsCopy} from './copy'
import {Availability,Pagination,ScheduleMeta} from './components'
import {usePsychAssignments,type Outcome} from './model/usePsychAssignments'
import {PsychSubmittedAttempt} from '@/features/client-attempt'
import {PsychSeries} from './PsychSeries'
import {SeriesContinuation} from './SeriesContinuation'
import {continuationCopy} from './continuationCopy'
import {attemptCopy} from '@/features/client-attempt/copy'
import {ExternalMethodPicker} from '@/features/external-results/ui/ExternalMethodPicker'
import {ExternalResultPanel} from '@/features/external-results/ui/ExternalResultPanel'
import {catalogCopy} from '@/features/manage-external-test-catalog/model/copy'
import {externalResultsCopy} from '@/features/external-results/model/copy'
import {ExternalAssignmentCatalogPicker} from './ExternalAssignmentCatalogPicker'
import {AssignmentBundleWorkspace} from '@/features/manage-assignment-bundle/ui/AssignmentBundleWorkspace'
import {bundleCopy} from '@/features/manage-assignment-bundle/model/copy'
import './assignments.css'

function message(copy:AssignmentsCopy,outcome:Outcome){return outcome==='uncertain'?copy.uncertain:outcome==='invalid'?copy.invalid:outcome==='missing'?copy.missing:outcome==='conflict'?copy.conflict:copy.error}

export function PsychAssignments({actorId,cardId,cardNumber,language,verified,close,accessBoundary}:{actorId:string;cardId:string;cardNumber:number;language:Language;verified:boolean;close:()=>void;accessBoundary:()=>void}){
 const [bundleOpen,setBundleOpen]=useState(false)
 const copy=assignmentsCopy[language],catalogLabels=catalogCopy[language],heading=useRef<HTMLHeadingElement>(null)
 const {
  continuationId,lockContinuation,finishContinuation,continued,
  visible,ready,data,catalog,page,setPage,sourcePage,editor,busy,notice,outcome,uncertain,hasAttempt,checked,fieldsDisabled,
  kind,selectedVersion,builtMode,changeBuiltMode,externalMode,changeExternalMode,catalogVersionId,setCatalogVersionId,selectedCatalog,visibility,title,url,sourceNote,methodVersionId,setMethodVersionId,methodEditing,setMethodEditing,firstDate,zone,early,total,mode,interval,missedPolicy,availableZones,
  openEditor,cancelEditor:cancel,submit:save,check,submittedSelection,openSubmitted,closeSubmitted,changeKind,changeVisibility,fillSavedLink,changeSourcePage,
  changeVersion,setTitle,setUrl,setSourceNote,setFirstDate,setZone,setEarly,changeTotal,changeMode,changeMissedPolicy,setInterval,
  listLoading,listFailed,reloadList,sourceLoading,sourceFailed,reloadSources,
 }=usePsychAssignments({actorId,cardId,verified,accessBoundary})
 useLayoutEffect(()=>{heading.current?.focus()},[])
 function cancelEditor(){cancel();heading.current?.focus()}
 async function submit(e:FormEvent){e.preventDefault();if(await save())heading.current?.focus()}
 if(bundleOpen)return <AssignmentBundleWorkspace key={actorId+':'+cardId+':bundle'} actorId={actorId} cardId={cardId} language={language} verified={verified&&visible} close={()=>setBundleOpen(false)} accessBoundary={accessBoundary} onCommitted={()=>void reloadList()}/>
 return <section className="assignments-workspace">
  <div className="assignments-heading"><h2 ref={heading} tabIndex={-1}>{visible?copy.assignmentFor+' №'+cardNumber:copy.title}</h2><div className="assignments-actions"><button className="button button-outline" type="button" disabled={busy||uncertain||methodEditing||!!submittedSelection||!!continuationId} onClick={close}>{copy.close}</button>{data&&<button className="button button-gold" type="button" disabled={busy||editor||!!submittedSelection||!!continuationId} onClick={openEditor}>{copy.newAssignment}</button>}{data&&<button className="button button-outline" type="button" disabled={busy||editor||!!submittedSelection||!!continuationId||uncertain} onClick={()=>setBundleOpen(true)}>{bundleCopy[language].open}</button>}</div></div>
  <p className="assignments-muted">{copy.intro}</p>
  {!visible?<p role="status" className="assignments-status">{copy.loading}</p>:<>
   {notice&&data&&<p role="status" className="assignments-status">{copy.created}</p>}
   {continued&&<p role="status" className="assignments-status">{continued==='EXTEND'?continuationCopy[language].extended:continuationCopy[language].created}</p>}
   {listLoading&&<p role="status" className="assignments-status">{copy.loading}</p>}
   {listFailed&&<p role="alert" className="assignments-error">{copy.error} <button type="button" className="button button-outline" onClick={()=>void reloadList()}>{copy.retry}</button></p>}
   {data&&<>
    {editor&&<div className="assignments-panel"><form className="assignments-form" onSubmit={e=>void submit(e)} noValidate aria-busy={busy}>
     <label className="assignments-field">{copy.source}<select autoFocus required value={kind} disabled={fieldsDisabled||methodEditing} onChange={e=>changeKind(e.target.value)}><option value="">{copy.chooseSource}</option><option value="BUILT_IN">{copy.builtIn}</option><option value="EXTERNAL">{copy.external}</option></select></label>
     {kind==='BUILT_IN'&&<>
      <label className="assignments-field">{copy.source}<select value={builtMode} disabled={fieldsDisabled} onChange={e=>changeBuiltMode(e.target.value)}><option value="ALL">{catalogLabels.allBuilt}</option><option value="SAVED">{catalogLabels.savedSelect}</option></select></label>{builtMode==='SAVED'&&<p className="assignments-muted">{catalogLabels.savedHint}</p>}
      <label className="assignments-field">{copy.chooseVersion}
       <select value={selectedVersion?.versionId??''} required disabled={fieldsDisabled||catalog?.kind!=='BUILT_IN'} onChange={e=>changeVersion(e.target.value)}>
        <option value="">{copy.chooseVersion}</option>
        {catalog?.kind==='BUILT_IN'&&catalog.items.map(x=><option key={x.versionId} value={x.versionId}>{x.title} · {copy.version} {x.versionNumber} · {x.kind==='SCORED'?copy.scored:copy.unscored}</option>)}
       </select>
      </label>
      <label className="assignments-field">{copy.visibility}
       <select value={selectedVersion?visibility:''} required disabled={fieldsDisabled||!selectedVersion} onChange={e=>changeVisibility(e.target.value)}>
        <option value="">{copy.chooseVisibility}</option>
        {selectedVersion?.kind==='SCORED'&&<option value="SCORES_ONLY">{copy.scoresOnly}</option>}
        {selectedVersion?.kind==='UNSCORED'&&<option value="FULL">{copy.full}</option>}
        {selectedVersion&&<option value="AFTER_REVIEW">{copy.afterReview}</option>}
       </select>
       {selectedVersion&&<span className="assignments-muted">{selectedVersion.kind==='SCORED'?copy.scoredHint:copy.visibilityHint}</span>}
      </label>
     </>}
     {kind==='EXTERNAL'&&<>
      <ExternalAssignmentCatalogPicker language={language} sourceLabel={copy.source} mode={externalMode} changeMode={changeExternalMode} disabled={fieldsDisabled} methodEditing={methodEditing} items={catalog?.kind==='CATALOG'?catalog.items:undefined} versionId={catalogVersionId} selectVersion={setCatalogVersionId} selected={selectedCatalog}/>
      {externalMode==='DIRECT'&&<>
      <label className="assignments-field">{copy.savedLinks}<select value="" disabled={fieldsDisabled||catalog?.kind!=='EXTERNAL'} onChange={e=>fillSavedLink(e.target.value)}><option value="">{copy.chooseLink}</option>{catalog?.kind==='EXTERNAL'&&catalog.items.map(x=><option key={x.id} value={x.id} disabled={!('url' in x)}>{x.title}</option>)}</select></label>
      <label className="assignments-field">{copy.titleField}<input required maxLength={200} value={title} disabled={fieldsDisabled} onChange={e=>setTitle(e.target.value)}/></label>
      <label className="assignments-field">{copy.url}<input required type="url" maxLength={2048} value={url} disabled={fieldsDisabled} onChange={e=>setUrl(e.target.value)}/><span className="assignments-muted">{copy.sourceHint}</span></label>
      <label className="assignments-field">{copy.sourceNote}<input maxLength={500} value={sourceNote} disabled={fieldsDisabled} onChange={e=>setSourceNote(e.target.value)}/></label>
      </>}
      <ExternalMethodPicker actorId={actorId} language={language} value={methodVersionId} select={setMethodVersionId} disabled={fieldsDisabled} accessBoundary={accessBoundary} onLock={setMethodEditing}/>
     </>}
     {kind&&sourceLoading&&<p role="status">{copy.loading}</p>}
     {kind&&sourceFailed&&<p role="alert" className="assignments-error">{copy.sourceError} <button className="button button-outline" type="button" disabled={fieldsDisabled} onClick={()=>void reloadSources()}>{copy.retry}</button></p>}
     {kind&&catalog&&<><Pagination page={sourcePage} total={catalog.total} limit={TEMPLATE_LIMIT} disabled={fieldsDisabled} copy={copy} change={changeSourcePage}/>{!catalog.items.length&&<p className="assignments-muted">{copy.sourceEmpty}</p>}</>}
     {kind==='BUILT_IN'&&<div className="assignments-schedule-fields">
      <label className="assignments-field">{copy.totalOccurrences}<input type="number" min={1} max={60} step={1} required value={total} disabled={fieldsDisabled} onChange={e=>changeTotal(e.target.value)}/></label>
      {Number(total)>1&&<><label className="assignments-field">{copy.scheduleMode}<select required value={mode} disabled={fieldsDisabled} onChange={e=>changeMode(e.target.value)}><option value="">{copy.chooseMode}</option><option value="calendar">{copy.calendar}</option><option value="afterCompletion">{copy.afterCompletion}</option></select></label>
       <label className="assignments-field">{copy.interval}<input type="number" min={1} max={365} step={1} required value={interval} disabled={fieldsDisabled} onChange={e=>setInterval(e.target.value)}/></label>
       {mode==='calendar'&&<label className="assignments-field">{copy.missedPolicy}<select required value={missedPolicy} disabled={fieldsDisabled} onChange={e=>changeMissedPolicy(e.target.value)}><option value="">{copy.choosePolicy}</option><option value="continue">{copy.policyContinue}</option><option value="pause">{copy.policyPause}</option></select><span className="assignments-muted">{copy.policyHint}</span></label>}
      </>}
     </div>}
     <label className="assignments-field">{copy.date}<input type="date" required value={firstDate} disabled={fieldsDisabled} onChange={e=>setFirstDate(e.target.value)}/></label>
     <label className="assignments-field">{copy.timezone}<input required list="assignment-timezones" maxLength={128} value={zone} disabled={fieldsDisabled} onChange={e=>setZone(e.target.value)}/><datalist id="assignment-timezones">{availableZones.map(x=><option key={x} value={x}/>)}</datalist><span className="assignments-muted">{copy.timezoneHint}</span></label>
     <label className="assignments-field">{copy.early}<input type="number" min={0} max={30} step={1} required value={early} disabled={fieldsDisabled} onChange={e=>setEarly(e.target.value)}/><span className="assignments-muted">{copy.earlyHint}</span></label>
     {outcome&&<p role="alert" className="assignments-error">{message(copy,outcome)}</p>}
     <div className="assignments-actions">
      {uncertain&&<><button className="button button-outline" type="button" disabled={busy||!verified} onClick={()=>void check()}>{copy.checkList}</button><button className="button button-outline" type="button" disabled={busy||!checked} onClick={cancelEditor}>{copy.discardAttempt}</button></>}
      <button className="button button-gold" type="submit" disabled={busy||!ready||methodEditing&&!uncertain||uncertain&&(!checked||!hasAttempt)}>{busy?copy.busy:uncertain?copy.retrySame:copy.newAssignment}</button>
      <button className="button button-outline" type="button" disabled={busy||uncertain||methodEditing} onClick={cancelEditor}>{copy.back}</button>
     </div>
    </form></div>}
    <div className="assignments-panel">{!data.items.length?<p>{copy.empty}</p>:<ul className="assignments-list">{data.items.map(item=><li className="assignments-item" key={item.id}>
     <div className="assignments-heading"><h3>{item.source.title}</h3>{!(submittedSelection===item.id&&item.schedule.mode!=='single')&&<Availability schedule={item.schedule} copy={copy}/>}</div><p className="assignments-muted">{item.source.kind==='BUILT_IN'?copy.builtIn+' · '+copy.version+' '+item.source.versionNumber:copy.external}</p>
     {!(submittedSelection===item.id&&item.schedule.mode!=='single')&&<ScheduleMeta schedule={item.schedule} copy={copy}/>}
     {!submittedSelection&&!editor&&item.source.kind==='BUILT_IN'&&item.schedule.mode!=='single'&&<SeriesContinuation
      actorId={actorId} assignment={item} language={language} accessBoundary={accessBoundary}
      disabled={busy||!!continuationId&&continuationId!==item.id}
      onLock={locked=>lockContinuation(item.id,locked)}
      onDone={action=>{finishContinuation(action);heading.current?.focus()}}
     />}
     {item.source.kind==='BUILT_IN'?<><p>{copy.visibility}: {item.source.resultVisibility==='FULL'?copy.full:item.source.resultVisibility==='SCORES_ONLY'?copy.scoresOnly:copy.afterReview}</p>{submittedSelection===item.id?(item.schedule.mode!=='single'?<PsychSeries key={actorId+':'+cardId+':'+item.id} actorId={actorId} cardId={cardId} assignmentId={item.id} visibility={item.source.resultVisibility} schedule={item.schedule} language={language} close={()=>{closeSubmitted();void reloadList();heading.current?.focus()}} accessBoundary={accessBoundary}/>:<PsychSubmittedAttempt key={actorId+':'+cardId+':'+item.id} actorId={actorId} cardId={cardId} assignmentId={item.id} visibility={item.source.resultVisibility} language={language} close={()=>{closeSubmitted();heading.current?.focus()}} accessBoundary={accessBoundary}/>):<button className='button button-outline' type='button' disabled={busy||editor||!!submittedSelection||!!continuationId||item.schedule.mode==='single'&&item.schedule.availability==='FINISHED'} onClick={()=>openSubmitted(item.id)}>{item.schedule.mode==='single'?attemptCopy[language].psychOpen:copy.seriesOpen}</button>}</>:<><p className="assignments-muted">{'url' in item.source?item.source.url:catalogLabels.blocked}{item.source.sourceNote&&' · '+item.source.sourceNote}</p>{item.source.methodVersionId&&<>{item.source.externalCompleted&&<p>{externalResultsCopy[language].completed}</p>}{submittedSelection===item.id?<ExternalResultPanel key={actorId+':'+cardId+':'+item.id} scope={{role:'PSYCHOLOGIST',actorId,cardId,assignmentId:item.id,methodVersionId:item.source.methodVersionId}} language={language} close={()=>{closeSubmitted();void reloadList();heading.current?.focus()}} accessBoundary={accessBoundary}/>:<button type="button" className="button button-outline" disabled={busy||editor||!!submittedSelection||!!continuationId||(item.schedule.availability==='NOT_YET_OPEN'||item.schedule.availability==='FINISHED')} onClick={()=>openSubmitted(item.id)}>{externalResultsCopy[language].openResult}</button>}</>}</>}
    </li>)}</ul>}
     <Pagination page={page} total={data.total} limit={ASSIGNMENT_LIMIT} copy={copy} disabled={busy||editor||!!submittedSelection||!!continuationId} change={setPage}/>
     <button className="button button-outline" type="button" disabled={busy||methodEditing||!!submittedSelection||!!continuationId} onClick={()=>void reloadList()}>{copy.refresh}</button>
    </div>
   </>}
  </>}
 </section>
}
