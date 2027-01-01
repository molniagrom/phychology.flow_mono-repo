import {useEffect,useState} from 'react'
import {type CatalogActor,type CatalogStatus,type CatalogMutation} from '@/entities/external-test-catalog'
import type {Language} from '@/shared/i18n'
import {useExternalCatalog} from '../model/useExternalCatalog'
import {catalogCopy} from '../model/copy'
import {Pagination} from './CatalogPagination'
import {CatalogList} from './CatalogList'
import {DraftEditor} from './CatalogDraftEditor'
import {BlockForm} from './CatalogBlockForm'
import './externalCatalog.css'
type Props={actor:CatalogActor;language:Language;verified:boolean;accessBoundary:()=>void;onLock?:(locked:boolean)=>void}
type Mode='catalog'|'saved'|'blocks'
const button='button button-outline',primary='button button-gold'
function Workspace({actor,language,mode,verified,accessBoundary,onLock}:Props&{mode:Mode}){
 const copy=catalogCopy[language],model=useExternalCatalog(actor,mode,verified,accessBoundary)
 const [create,setCreate]=useState(false),[search,setSearch]=useState(''),[confirmation,setConfirmation]=useState<{message:string;op:CatalogMutation}|null>(null)
 const [previousVerified,setPreviousVerified]=useState(verified)
 if(previousVerified!==verified){setPreviousVerified(verified);if(!verified){setCreate(false);setConfirmation(null);setSearch('')}}
 if(model.draft&&create)setCreate(false)
 useEffect(()=>{const clear=()=>{setCreate(false);setConfirmation(null);setSearch('')};const visibility=()=>{if(document.hidden)clear()};window.addEventListener('focus',clear);window.addEventListener('pagehide',clear);document.addEventListener('visibilitychange',visibility);return()=>{window.removeEventListener('focus',clear);window.removeEventListener('pagehide',clear);document.removeEventListener('visibilitychange',visibility)}},[])
 const locked=!!(model.busy||model.pending||model.draft||create||confirmation)
 useEffect(()=>{onLock?.(locked);return()=>onLock?.(false)},[locked,onLock])
 const disabled=model.busy||!!model.pending||model.loading||model.failure==='conflict'
 const filterDisabled=disabled||!!model.draft||create||!!confirmation
 function refresh(){if((model.draft||create)&&!model.pending&&!window.confirm(copy.discardDraft))return;setCreate(false);setConfirmation(null);if(!model.pending)model.closeDraft();model.refresh()}
 const admin=actor.role==='ADMIN'
 if(!verified)return <p role="status">{copy.loading}</p>
 return <section className="external-catalog" aria-label={copy[mode]}><h2>{copy[mode]}</h2><p>{mode==='saved'?copy.savedIntro:admin?copy.adminIntro:copy.intro}</p>
 {model.loading&&<p role="status">{copy.loading}</p>}
 {model.failure&&<p role="alert" className="catalog-error">{model.failure==='conflict'?copy.conflict:model.failure==='invalid'?copy.invalid:model.failure==='uncertain'?copy.uncertain:copy.failed}</p>}
 {model.notice&&<p role="status">{copy.done}</p>}
 <div className="catalog-actions"><button type="button" className={button} disabled={model.busy||model.loading} onClick={refresh}>{copy.check}</button>
 {model.pending&&!model.busy&&<><button type="button" className={primary} disabled={!model.checked||model.loading} onClick={model.retry}>{copy.retry}</button><button type="button" className={button} disabled={!model.checked||model.loading} onClick={()=>{if(window.confirm(copy.discardWarning))model.abandon()}}>{copy.discard}</button></>}</div>
 {!model.loading&&model.data&&<>
 {mode==='catalog'&&<form className="catalog-panel" onSubmit={e=>{e.preventDefault();if(!filterDisabled)model.filter(model.status,search)}}>{admin&&<label>{copy.all}<select value={model.status} disabled={filterDisabled} onChange={e=>model.filter(e.target.value as CatalogStatus,search)}><option value="ALL">{copy.all}</option><option value="DRAFT">{copy.draft}</option><option value="ACTIVE">{copy.active}</option><option value="ARCHIVED">{copy.archived}</option></select></label>}<label>{copy.search}<input value={search} maxLength={200} disabled={filterDisabled} onChange={e=>setSearch(e.target.value)}/></label><button type="submit" className={button} disabled={filterDisabled}>{copy.find}</button></form>}
 {mode==='catalog'&&admin&&<>{!model.draft&&!create&&<button className={primary} type="button" disabled={disabled||!!confirmation} onClick={()=>setCreate(true)}>{copy.create}</button>}
 {(model.draft||create)&&<DraftEditor key={model.draft?model.draft.id+':'+model.draft.revision:'new'} draft={model.draft} model={model} copy={copy} disabled={disabled} close={()=>{setCreate(false);model.closeDraft()}}/>}</>}
 {mode==='blocks'&&<BlockForm model={model} copy={copy} disabled={disabled||!!confirmation}/>}
 {confirmation&&<div className="catalog-panel catalog-warning"><p>{confirmation.message}</p><div className="catalog-actions"><button className={primary} type="button" disabled={disabled} onClick={()=>{model.write(confirmation.op);setConfirmation(null)}}>{copy.confirm}</button><button className={button} type="button" onClick={()=>setConfirmation(null)}>{copy.cancel}</button></div></div>}
 <CatalogList data={model.data} copy={copy} model={model} disabled={disabled} confirming={!!confirmation} editorOpen={!!model.draft||create} confirm={setConfirmation}/>
 <Pagination page={model.page} total={model.data.total} copy={copy} disabled={disabled||!!model.draft||create||!!confirmation} change={model.goPage}/>
 {mode==='saved'&&model.built&&<><h3>{copy.built}</h3><ul className="catalog-grid">{model.built.items.filter(x=>x.scope==='GLOBAL').map(x=><li className="catalog-card" key={x.templateId}><h3>{x.title}</h3><p>{copy.version} {x.versionNumber}</p><button type="button" className={button} disabled={disabled} onClick={()=>model.write({kind:'SAVED',savedKind:'BUILT_IN',id:x.templateId,save:true})}>{copy.add}</button></li>)}</ul><Pagination page={model.builtPage} total={model.built.total} copy={copy} disabled={disabled} change={model.changeBuiltPage}/></>}
 </>}
 </section>
}
export function ExternalCatalogWorkspace(props:Props&{mode?:Mode}){
 const {actor,mode='catalog'}=props
 return <Workspace key={actor.role+':'+actor.id+':'+mode} {...props} mode={mode}/>
}
