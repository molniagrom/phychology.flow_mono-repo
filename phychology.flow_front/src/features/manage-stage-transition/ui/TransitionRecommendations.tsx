import type {TransitionPreview} from '@/entities/stage-transition/model/recommendationSchemas'
import {ScheduleMeta,Availability} from '@/features/manage-assignments/components'
import {assignmentsCopy} from '@/features/manage-assignments/copy'
import type {Language} from '@/shared/i18n'
import {sourceKey,type CatalogVM,type TransitionDraftRow,type TransitionDraftField} from '../model/recommendationDraft'
import type {RecommendationSource} from '@/entities/stage-transition/model/recommendationSchemas'
import {recommendationCopy,type RecommendationCopy} from '../model/recommendationCopy'
import {RecommendationCatalog,RecommendationSourceLabel} from './RecommendationCatalog'

export type RowField=TransitionDraftField

function ScheduleFields({row,copy,onChange}:{row:TransitionDraftRow;copy:RecommendationCopy;onChange:(field:RowField,value:string)=>void}){
 const builtin=row.source.kind==='BUILT_IN'
 const series=builtin&&Number(row.total)>1
 return <fieldset className="stage-rec-form">
  <legend>{copy.chooseSchedule}</legend>
  <div className="stage-rec-schedule">
   <label className="stage-rec-field">{copy.date}<input type="date" value={row.firstDate} required onChange={e=>onChange('firstDate',e.currentTarget.value)}/></label>
   <label className="stage-rec-field">{copy.timezone}<input value={row.timeZone} maxLength={128} required onChange={e=>onChange('timeZone',e.currentTarget.value)}/><span className="stage-transition-muted">{copy.timezoneHint}</span></label>
   <label className="stage-rec-field">{copy.early}<input type="number" min={0} max={30} step={1} required value={row.earlyOpeningDays} onChange={e=>onChange('earlyOpeningDays',e.currentTarget.value)}/></label>
   {builtin?<label className="stage-rec-field">{copy.total}<input type="number" min={1} max={60} step={1} value={row.total} required onChange={e=>onChange('total',e.currentTarget.value)}/></label>:<p className="stage-transition-muted">{copy.single}</p>}
   {series&&<>
    <label className="stage-rec-field">{copy.scheduleMode}<select value={row.mode} required onChange={e=>onChange('mode',e.currentTarget.value)}>
     <option value="">{copy.chooseMode}</option><option value="calendar">{copy.calendar}</option><option value="afterCompletion">{copy.afterCompletion}</option>
    </select></label>
    <label className="stage-rec-field">{copy.interval}<input type="number" min={1} max={365} step={1} value={row.intervalDays} required onChange={e=>onChange('intervalDays',e.currentTarget.value)}/></label>
    {row.mode==='calendar'&&<label className="stage-rec-field">{copy.missedPolicy}<select value={row.missedPolicy} required onChange={e=>onChange('missedPolicy',e.currentTarget.value)}>
     <option value="">{copy.choosePolicy}</option><option value="continue">{copy.continueCalendar}</option><option value="pause">{copy.pauseCalendar}</option>
    </select></label>}
   </>}
   {builtin&&<label className="stage-rec-field">{copy.visibility}<select value={row.resultVisibility} required onChange={e=>onChange('resultVisibility',e.currentTarget.value)}>
    <option value="">{copy.chooseVisibility}</option>{row.source.kind==='BUILT_IN'&&row.source.templateKind==='SCORED'?<option value="SCORES_ONLY">{copy.scoresOnly}</option>:<option value="FULL">{copy.full}</option>}<option value="AFTER_REVIEW">{copy.afterReview}</option>
   </select></label>}
  </div>
 </fieldset>
}

type Props={
 language:Language
 recommendations:RecommendationSource[]
 recommendationState:'idle'|'loading'|'ready'|'error'
 rows:TransitionDraftRow[]
 catalog:CatalogVM
 onSelectRecommendation:(source:RecommendationSource,selected:boolean)=>void
 onRemoveRow:(id:string)=>void
 onChangeRow:(id:string,field:RowField,value:string)=>void
 onReloadRecommendations:()=>void
}
export function TransitionRecommendations({language,recommendations,recommendationState,rows,catalog,onSelectRecommendation,onRemoveRow,onChangeRow,onReloadRecommendations}:Props){
 const copy=recommendationCopy[language]
 const chosen=new Set(rows.map(row=>sourceKey(row.source)))
 return <section className="stage-rec-editor" aria-labelledby="transition-tests-title">
  <h3 id="transition-tests-title">{copy.transitionTitle}</h3>
  <p className="stage-transition-muted">{copy.transitionNote}</p>
  {recommendationState==='loading'&&<p role="status" className="stage-transition-status">{copy.loading}</p>}
  {recommendationState==='error'&&<div className="stage-rec-actions"><p role="alert" className="stage-transition-error">{copy.error}</p><button type="button" className="button button-outline" onClick={onReloadRecommendations}>{copy.retry}</button></div>}
  {recommendationState==='ready'&&<>
   {!recommendations.length?<p className="stage-transition-muted">{copy.emptyRecommendations}</p>:<ul className="stage-rec-list">
    {recommendations.map(source=><li className="stage-rec-row" key={sourceKey(source)}>
     <RecommendationSourceLabel source={source} copy={copy}/>
     <label className="stage-rec-choice"><input type="checkbox" checked={chosen.has(sourceKey(source))} disabled={source.kind==='EXTERNAL'&&'linkStatus' in source||!chosen.has(sourceKey(source))&&rows.length>=20} onChange={e=>onSelectRecommendation(source,e.currentTarget.checked)}/><span>{copy.select}: {source.title}</span></label>
    </li>)}
   </ul>}
   <RecommendationCatalog catalog={catalog} language={language} disabled={rows.length>=20}/>
   <p className="stage-transition-muted" role="status">{copy.selected}: {rows.length} / 20</p>
   {rows.length===0?<p className="stage-transition-muted">{copy.noAssignments}</p>:<ul className="stage-rec-list">
    {rows.map(row=><li key={row.id} className="stage-rec-row">
     <RecommendationSourceLabel source={row.source} copy={copy}/>
     <ScheduleFields row={row} copy={copy} onChange={(field,value)=>onChangeRow(row.id,field,value)}/>
     <div className="stage-rec-actions"><button type="button" className="button button-outline" aria-label={copy.remove+': '+row.source.title} onClick={()=>onRemoveRow(row.id)}>{copy.remove}</button><span className="stage-transition-muted">{copy.removeNote}</span></div>
    </li>)}
   </ul>}
  </>}
 </section>
}

type ReviewProps={
 language:Language
 preview:TransitionPreview
 rows:TransitionDraftRow[]
 resolutions:Record<string,'CONTINUE'|'FINISH_AND_NEW'>
 onResolution:(id:string,action:'CONTINUE'|'FINISH_AND_NEW')=>void
 disabled:boolean
}
function DraftSummary({row,copy}:{row:TransitionDraftRow;copy:RecommendationCopy}){
 const series=row.source.kind==='BUILT_IN'&&Number(row.total)>1
 return <dl className="stage-transition-meta">
  <div><dt>{copy.date}</dt><dd><time dateTime={row.firstDate}>{row.firstDate}</time></dd></div>
  <div><dt>{copy.timezone}</dt><dd>{row.timeZone}</dd></div>
  <div><dt>{copy.early}</dt><dd>{row.earlyOpeningDays}</dd></div>
  <div><dt>{copy.total}</dt><dd>{row.total}</dd></div>
  {series&&<>
   <div><dt>{copy.scheduleMode}</dt><dd>{row.mode==='calendar'?copy.calendar:copy.afterCompletion}</dd></div>
   <div><dt>{copy.interval}</dt><dd>{row.intervalDays}</dd></div>
   {row.mode==='calendar'&&<div><dt>{copy.missedPolicy}</dt><dd>{row.missedPolicy==='pause'?copy.pauseCalendar:copy.continueCalendar}</dd></div>}
  </>}
  {row.source.kind==='BUILT_IN'&&<div><dt>{copy.visibility}</dt><dd>{row.resultVisibility==='SCORES_ONLY'?copy.scoresOnly:row.resultVisibility==='AFTER_REVIEW'?copy.afterReview:copy.full}</dd></div>}
 </dl>
}
export function TransitionDecisionReview({language,preview,rows,resolutions,onResolution,disabled}:ReviewProps){
 const copy=recommendationCopy[language],assignmentCopy=assignmentsCopy[language]
 return <section className="stage-rec-editor" aria-labelledby="transition-review-tests">
  <h3 id="transition-review-tests">{copy.review}</h3>
  <p className="stage-transition-muted">{copy.selected}: {preview.items.length}</p>
  {!preview.items.length?<p className="stage-transition-warning">{copy.noAssignments}</p>:<ul className="stage-rec-list">
   {preview.items.map(item=>{
    const row=rows.find(row=>row.id===item.clientRequestId)
    if(!row)return <li className="stage-rec-row" key={item.clientRequestId}><p role="alert" className="stage-transition-error">{copy.stale}</p></li>
    const selected=resolutions[row.id]
    return <li className="stage-rec-row" key={row.id}>
     <RecommendationSourceLabel source={row.source} copy={copy}/>
     {!item.conflicts.length?<><p><strong>{copy.create}</strong></p><p className="stage-transition-muted">{copy.createNote}</p><DraftSummary row={row} copy={copy}/></>:<>
      <div className="stage-rec-conflict">
       <h3>{copy.conflict}</h3>
       {item.conflicts.map(({assignment})=><div className="stage-rec-row" key={assignment.id}>
        <strong>{assignment.source.title}</strong>
        {assignment.source.kind==='BUILT_IN'&&<p className="stage-transition-muted">{copy.version} {assignment.source.versionNumber}</p>}
        <Availability schedule={assignment.schedule} copy={assignmentCopy}/>
        <ScheduleMeta schedule={assignment.schedule} copy={assignmentCopy}/>
        {assignment.source.kind==='BUILT_IN'&&<p>{copy.visibility}: {assignment.source.resultVisibility==='AFTER_REVIEW'?copy.afterReview:assignment.source.resultVisibility==='SCORES_ONLY'?copy.scoresOnly:copy.full}</p>}
       </div>)}
       {item.conflicts.length!==1?<p role="alert" className="stage-transition-error">{copy.multipleConflict}</p>:<fieldset className="stage-rec-form">
        <legend>{copy.chooseDecision}</legend>
        <label className="stage-rec-choice">
         <input type="radio" name={'transition-decision-'+row.id} value="CONTINUE" checked={selected==='CONTINUE'} disabled={disabled} onChange={()=>onResolution(row.id,'CONTINUE')}/>
         <span><strong>{copy.continueSeries}</strong><br/>{copy.continueNote}</span>
        </label>
        <label className="stage-rec-choice">
         <input type="radio" name={'transition-decision-'+row.id} value="FINISH_AND_NEW" checked={selected==='FINISH_AND_NEW'} disabled={disabled} onChange={()=>onResolution(row.id,'FINISH_AND_NEW')}/>
         <span><strong>{copy.finishNew}</strong><br/>{copy.finishNote}</span>
        </label>
       </fieldset>}
      </div>
      {selected==='FINISH_AND_NEW'&&<div className="stage-rec-summary"><h3>{copy.chooseSchedule}</h3><DraftSummary row={row} copy={copy}/></div>}
     </>}
    </li>
   })}
  </ul>}
  <p className="stage-transition-warning">{copy.confirmNote}</p>
 </section>
}
