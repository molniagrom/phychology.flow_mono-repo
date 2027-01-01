import {useLayoutEffect,useRef,useState} from 'react'
import type {Language} from '@/shared/i18n'
import type {AssignmentBundleVM} from '../model/useAssignmentBundle'
import {bundleCopy,type BundleCopy} from '../model/copy'
import './assignmentBundle.css'
type Candidate=AssignmentBundleVM['catalog']['items'][number]
type Row=AssignmentBundleVM['rows'][number]
const outline='button button-outline',primary='button button-gold'
function candidateKey(source:Candidate){return source.kind+':'+('versionId' in source?source.versionId:source.id)}
function CandidateTitle({source,copy}:{source:Candidate;copy:BundleCopy}){
 return <><strong>{'versionNumber' in source?copy.version+' '+source.versionNumber+' · ':''}{source.title}</strong><p>{source.kind==='BUILT_IN'?copy.built+' · '+(source.templateKind==='SCORED'?copy.scored:copy.unscored):source.kind==='EXTERNAL'?copy.external+' · '+source.domain:copy.personal}</p>{source.kind==="PERSONAL_LINK"&&<p>{source.url}</p>}</>
}
function Catalog({vm,copy}:{vm:AssignmentBundleVM;copy:BundleCopy}){
 const {catalog,rows}=vm
 const filters={BUILT_IN:copy.built,EXTERNAL:copy.external,SAVED:copy.saved,PERSONAL_LINKS:copy.personal}
 const pageCount=Math.max(1,Math.ceil(catalog.total/catalog.limit))
 return <section className="assignment-bundle-panel"><h3>{copy.source}</h3>
  <label className="assignment-bundle-field">{copy.source}<select disabled={vm.checking} value={catalog.kind} onChange={e=>catalog.onKindChange(e.currentTarget.value as typeof catalog.kind)}>{Object.entries(filters).map(([kind,title])=><option key={kind} value={kind}>{title}</option>)}</select></label>
  {catalog.status==='loading'&&<p role="status">{copy.loading}</p>}
  {catalog.status==='error'&&<p role="alert">{copy.error} <button type="button" className={outline} onClick={catalog.onRetry}>{copy.retry}</button></p>}
  {catalog.status==='ready'&&<>{catalog.items.length===0?<p>{copy.empty}</p>:<ul className="assignment-bundle-list">{catalog.items.map(source=>{
   const selected=rows.some(row=>candidateKey(row.source)===candidateKey(source))
   return <li className="assignment-bundle-card" key={candidateKey(source)}><CandidateTitle source={source} copy={copy}/><button type="button" className={outline} disabled={vm.checking||selected||rows.length>=20} aria-label={copy.choose+' '+source.title+('versionNumber' in source?' · '+copy.version+' '+source.versionNumber:'')} onClick={()=>vm.onAdd(source)}>{selected?copy.count:copy.choose}</button></li>
  })}</ul>}
  <div className="assignment-bundle-actions" role="group" aria-label={copy.page}><button type="button" className={outline} disabled={vm.checking||catalog.page<=1} onClick={()=>catalog.onPageChange(catalog.page-1)}>{copy.previous}</button><span>{copy.page} {catalog.page} / {pageCount}</span><button type="button" className={outline} disabled={vm.checking||catalog.page>=pageCount} onClick={()=>catalog.onPageChange(catalog.page+1)}>{copy.next}</button></div>
  </>}
 </section>
}
function SelectedRow({row,vm,copy}:{row:Row;vm:AssignmentBundleVM;copy:BundleCopy}){
 const source=row.source
 return <li className="assignment-bundle-card"><CandidateTitle source={source} copy={copy}/><p>{copy.one}</p>
  <label className="assignment-bundle-field">{copy.date}<input type="date" disabled={vm.checking} required value={row.firstDate} onChange={e=>vm.onChange(row.id,'firstDate',e.currentTarget.value)}/></label>
  <label className="assignment-bundle-field">{copy.zone}<input list="bundle-zones" disabled={vm.checking} required maxLength={128} value={row.timeZone} placeholder={copy.selectZone} onChange={e=>vm.onChange(row.id,'timeZone',e.currentTarget.value)}/><span>{copy.zoneHint}</span></label>
  <label className="assignment-bundle-field">{copy.early}<input type="number" disabled={vm.checking} min={0} max={30} step={1} required value={row.earlyOpeningDays} onChange={e=>vm.onChange(row.id,'earlyOpeningDays',e.currentTarget.value)}/></label>
  {source.kind==='BUILT_IN'?<label className="assignment-bundle-field">{copy.visibility}<select disabled={vm.checking} required value={row.resultVisibility} onChange={e=>vm.onChange(row.id,'resultVisibility',e.currentTarget.value)}><option value="">{copy.chooseVisibility}</option>{source.templateKind==='SCORED'?<option value="SCORES_ONLY">{copy.scores}</option>:<option value="FULL">{copy.full}</option>}<option value="AFTER_REVIEW">{copy.reviewed}</option></select></label>:<p>{copy.externalNote}</p>}
  <button type="button" className={outline} disabled={vm.checking} aria-label={copy.remove+' '+source.title} onClick={()=>vm.onRemove(row.id)}>{copy.remove}</button>
 </li>
}
function ReviewRow({row,copy}:{row:Row;copy:BundleCopy}){
 const visibility=row.resultVisibility==='FULL'?copy.full:row.resultVisibility==='SCORES_ONLY'?copy.scores:copy.reviewed
 return <li className="assignment-bundle-card"><CandidateTitle source={row.source} copy={copy}/><dl><div><dt>{copy.date}</dt><dd><time dateTime={row.firstDate}>{row.firstDate}</time></dd></div><div><dt>{copy.zone}</dt><dd>{row.timeZone}</dd></div><div><dt>{copy.early}</dt><dd>{row.earlyOpeningDays}</dd></div><div><dt>{copy.visibility}</dt><dd>{row.source.kind==='BUILT_IN'?visibility:copy.externalVisibility}</dd></div></dl></li>
}
export function AssignmentBundleView({language,vm,close}:{language:Language;vm:AssignmentBundleVM;close?:()=>void}){
 const copy=bundleCopy[language],heading=useRef<HTMLHeadingElement>(null),[closing,setClosing]=useState(false),cancel=useRef<HTMLButtonElement>(null)
 useLayoutEffect(()=>{heading.current?.focus()},[vm.state])
 useLayoutEffect(()=>{if(closing)cancel.current?.focus()},[closing])
 const leave=()=>{setClosing(false);(close??vm.onClose)()}
 const requestClose=()=>{if(vm.state==='ready'&&vm.rows.length>0||vm.state==='review'||vm.state==='uncertain')setClosing(true);else leave()}
 const canClose=!vm.checking&&vm.state!=='committing'&&(vm.state!=='uncertain'||vm.checked)
 const title=vm.state==='review'?copy.reviewHeading:copy.title
 const error=vm.error==='invalid'?copy.invalid:vm.error==='conflict'?copy.conflict:vm.error==='uncertain'?copy.uncertain:copy.error
 return <section className="assignment-bundle" aria-busy={vm.checking||vm.state==='committing'}>
  <div className="assignment-bundle-heading"><h2 ref={heading} tabIndex={-1}>{title}</h2><button type="button" className={outline} disabled={!canClose} onClick={requestClose}>{copy.close}</button></div>
  {closing&&<section className="assignment-bundle-panel" aria-labelledby="bundle-close-heading" onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();setClosing(false);heading.current?.focus()}}}><h3 id="bundle-close-heading">{copy.close}</h3><p>{vm.state==="uncertain"?copy.leaveUncertain:copy.closeWarning}</p><div className="assignment-bundle-actions"><button ref={cancel} type="button" className={outline} onClick={()=>{setClosing(false);heading.current?.focus()}}>{copy.cancel}</button><button type="button" className={outline} onClick={leave}>{copy.leave}</button></div></section>}
  {!closing&&<>
  {vm.error&&vm.state!=='uncertain'&&<p role="alert" className="assignment-bundle-error">{error}</p>}
  {vm.state==='ready'&&<><p>{copy.intro}</p><div className="assignment-bundle-grid"><Catalog vm={vm} copy={copy}/><section className="assignment-bundle-panel"><h3>{copy.selected} ({vm.rows.length})</h3><p>{copy.limit}</p><datalist id="bundle-zones">{vm.availableZones.map(zone=><option key={zone} value={zone}/>)}</datalist>{vm.rows.length===0?<p>{copy.none}</p>:<ul className="assignment-bundle-list">{vm.rows.map(row=><SelectedRow key={row.id} row={row} vm={vm} copy={copy}/>)}</ul>}<button type="button" className={primary} disabled={!vm.canReview||vm.checking} onClick={vm.onReview}>{copy.review}</button></section></div></>}
  {vm.state==='review'&&<section className="assignment-bundle-panel"><p>{copy.reviewNote}</p>{vm.stage&&<p>{copy.card} #{vm.stage.cardNumber} · {copy.stage}: <strong>{vm.stage.title}</strong> · {copy.revision} {vm.stage.revision}</p>}<p>{copy.reviewDate}</p><p>{copy.selected}: {vm.rows.length}</p><ul className="assignment-bundle-list">{vm.rows.map(row=><ReviewRow key={row.id} row={row} copy={copy}/>)}</ul><div className="assignment-bundle-actions"><button type="button" className={outline} disabled={vm.checking} onClick={vm.onBack}>{copy.back}</button><button type="button" className={primary} disabled={vm.checking||!vm.stage} onClick={vm.onConfirm}>{copy.confirm}</button></div></section>}
  {vm.state==='committing'&&<p role="status">{copy.working}</p>}
  {vm.state==='uncertain'&&<section className="assignment-bundle-panel"><p role="alert">{copy.uncertain}</p><div className="assignment-bundle-actions"><button type="button" className={outline} disabled={vm.checking} onClick={vm.onCheck}>{copy.check}</button><button type="button" className={primary} disabled={!vm.checked||vm.checking} onClick={vm.onRetry}>{copy.same}</button></div></section>}
  {vm.state==='done'&&<section className="assignment-bundle-panel"><p role="status">{copy.done} {copy.doneCount}: {vm.receipt?.assignmentIds.length??0}</p><button type="button" className={outline} onClick={leave}>{copy.close}</button></section>}
  {vm.state==='retired'&&<p role="status">{copy.retired}</p>}
  {vm.state==='error'&&<p role="alert">{copy.error}</p>}
  </>}
 </section>
}
