import {useLayoutEffect,useRef} from 'react'
import type {Language} from '@/shared/i18n'
import {sourceKey,isBlockedRecommendation,type CatalogVM} from '../model/recommendationDraft'
import type {RecommendationSource} from '@/entities/stage-transition/model/recommendationSchemas'
import {recommendationCopy} from '../model/recommendationCopy'
import {RecommendationCatalog,RecommendationSourceLabel} from './RecommendationCatalog'
import './stageTransition.css'

type Props={
 language:Language
 protocolTitle:string
 protocolVersionNumber:number
 stages:{id:string;title:string;position:number}[]
 stageId:string
 state:'idle'|'loading'|'ready'|'saving'|'error'|'retired'
 items:RecommendationSource[]
 catalog:CatalogVM
 dirty:boolean
 error:'load'|'conflict'|'invalid'|'uncertain'|null
 onStageChange:(id:string)=>void
 onRemove:(key:string)=>void
 onSave:()=>void
 onReset:()=>void
 onCheck:()=>void
 onClose:()=>void
}
export function StageRecommendationsEditor({language,protocolTitle,protocolVersionNumber,stages,stageId,state,items,catalog,dirty,error,onStageChange,onRemove,onSave,onReset,onCheck,onClose}:Props){
 const copy=recommendationCopy[language]
 const heading=useRef<HTMLHeadingElement>(null)
 const ready=state==='ready',busy=state==='loading'||state==='saving'
 const showPrivate=state!=='retired'
 const selectedStage=showPrivate?stages.find(x=>x.id===stageId):undefined
 useLayoutEffect(()=>{heading.current?.focus()},[])
 return <section className="protocols-panel stage-rec-editor" aria-labelledby="stage-rec-title" aria-busy={busy}>
  <div className="stage-transition-heading"><h2 ref={heading} id="stage-rec-title" tabIndex={-1}>{copy.configureTitle}</h2>
   <button className="button button-outline" type="button" disabled={state==='saving'||dirty} onClick={onClose}>{copy.close}</button></div>
  {showPrivate?<><p className="stage-transition-muted">{protocolTitle} · {copy.version} {protocolVersionNumber}</p>
   <p className="stage-transition-muted">{copy.configureNote}</p>
   <label className="stage-rec-field">{copy.stage}<select value={selectedStage?.id??''} disabled={busy||dirty} onChange={e=>onStageChange(e.currentTarget.value)}><option value="">{copy.selectStage}</option>
    {stages.map(stage=><option key={stage.id} value={stage.id}>{stage.title}</option>)}
   </select></label>
   {selectedStage&&<p className="stage-transition-muted">{copy.stage}: {selectedStage.title}</p>}
  </>:null}
  {state==='loading'&&<p role="status" className="stage-transition-status">{copy.loading}</p>}
  {state==='retired'&&<div className="stage-rec-actions"><p className="stage-transition-status" role="status">{copy.loading}</p><button type="button" className="button button-outline" onClick={onCheck}>{copy.retry}</button></div>}
  {(ready||state==='saving')&&selectedStage&&<>
   <h3>{copy.configured}</h3>
   {!items.length?<p className="stage-transition-muted">{copy.emptyConfigured}</p>:<ul className="stage-rec-list">
    {items.map(source=><li className="stage-rec-row" key={sourceKey(source)}>
     <RecommendationSourceLabel source={source} copy={copy}/>
     <div className="stage-rec-actions"><button className="button button-outline" type="button" disabled={!ready} aria-label={copy.remove+': '+source.title} onClick={()=>onRemove(sourceKey(source))}>{copy.remove}</button></div>
    </li>)}
   </ul>}
   <p className="stage-transition-muted" role="status">{copy.selected}: {items.length} / 20. {copy.maxItems}</p>
   <RecommendationCatalog key={stageId} catalog={catalog} language={language} disabled={!ready||items.length>=20}/>
   <div className="stage-rec-actions">
    <button className="button button-gold" type="button" disabled={!ready||!dirty||items.some(isBlockedRecommendation)} onClick={onSave}>{state==='saving'?copy.saving:copy.save}</button>
    <button className="button button-outline" type="button" disabled={!ready||!dirty} onClick={onReset}>{copy.cancel}</button>
   </div>
   {!dirty&&ready&&<p role="status" className="stage-transition-muted">{copy.unchanged}</p>}
  </>}
  {state==='error'&&<div className="stage-rec-form"><p role="alert" className="stage-transition-error">{error==='conflict'?copy.conflictError:error==='uncertain'?copy.saveError:error==='invalid'?copy.invalid:copy.error}</p>
   <div className="stage-rec-actions"><button type="button" className="button button-outline" onClick={onCheck}>{copy.retry}</button></div>
  </div>}
 </section>
}
