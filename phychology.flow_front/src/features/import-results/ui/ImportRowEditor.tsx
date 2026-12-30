import {useImportCatalog} from '../model/useImportCatalog'
import {patchScore} from '../model/importDraft'
import type {ImportCopy} from '../model/copy'
import type {ImportEditRow,ImportRawInput,ImportScope} from '@/entities/result-import'
import type {HistoricalVersion} from '@/entities/manual-results'
function VersionOptions({current,items,selected,copy}:{current:string;items?:HistoricalVersion[];selected?:HistoricalVersion|null;copy:ImportCopy}){
 const options=[...(items??[])]
 if(selected&&!options.some(x=>x.versionId===selected.versionId))options.unshift(selected)
 return <><option value="">{copy.choose}</option>{current&&!options.some(x=>x.versionId===current)&&<option value={current}>{copy.unknown}: {current}</option>}{options.map(v=><option key={v.versionId} value={v.versionId}>v{v.versionNumber} · {v.title}</option>)}</>
}
function Pagination({page,total,change,copy,disabled}:{page:number;total?:number;change:(page:number)=>void;copy:ImportCopy;disabled:boolean}){
 return <div className="import-results-actions"><button type="button" className="button button-outline" disabled={disabled||page<=1} onClick={()=>change(page-1)}>{copy.prev}</button><span>{copy.page} {page}</span><button type="button" className="button button-outline" disabled={disabled||total===undefined||page>=Math.ceil(total/20)} onClick={()=>change(page+1)}>{copy.next}</button></div>
}
export function ImportRowEditor({scope,row,copy,disabled,edit,accessBoundary}:{scope:ImportScope;row:ImportEditRow;copy:ImportCopy;disabled:boolean;edit:(patch:Partial<ImportRawInput>)=>void;accessBoundary:()=>void}){
 const catalog=useImportCatalog(scope,row,accessBoundary)
 const fields=catalog.fields?.test.versionId===row.versionId?catalog.fields.fields:null
 const protocol=catalog.protocol?.versionId===row.protocolVersionId?catalog.protocol:null
 const slotCount=fields?Math.max(fields.length,row.scores.reduce((n,v,i)=>v!==null&&v!==''?Math.max(n,i+1):n,0)):10
 return <div className="import-results-fields">
  <p className="import-results-warning">{copy.reset}</p>
  {catalog.error&&<p role="alert" className="import-results-error">{copy.catalogError} <button type="button" className="button button-outline" disabled={disabled} onClick={catalog.retry}>{copy.retry}</button></p>}
  <label className="import-results-field">{copy.source}<select disabled={disabled} value={row.source} onChange={e=>edit({source:e.target.value})}><option value="">{copy.choose}</option>{row.source&&row.source!=='BUILT_IN'&&row.source!=='EXTERNAL'&&<option value={row.source}>{copy.unknown}: {row.source}</option>}<option value="BUILT_IN">{copy.builtIn}</option><option value="EXTERNAL">{copy.external}</option></select></label>
  <label className="import-results-field">{copy.version}<select disabled={disabled||row.source!=='BUILT_IN'&&row.source!=='EXTERNAL'} value={row.versionId} onChange={e=>edit({versionId:e.target.value})}><VersionOptions current={row.versionId} items={catalog.versions?.items} selected={catalog.fields?.test} copy={copy}/></select></label>
  <Pagination page={catalog.versionPage} total={catalog.versions?.total} change={catalog.setVersionPage} copy={copy} disabled={disabled}/>
  <label className="import-results-field">{copy.protocol}<select disabled={disabled} value={row.protocolVersionId} onChange={e=>edit({protocolVersionId:e.target.value})}><VersionOptions current={row.protocolVersionId} items={catalog.protocols?.items} selected={protocol} copy={copy}/></select></label>
  <Pagination page={catalog.protocolPage} total={catalog.protocols?.total} change={catalog.setProtocolPage} copy={copy} disabled={disabled}/>
  <label className="import-results-field">{copy.stage}<select disabled={disabled||!protocol} value={row.stageId} onChange={e=>edit({stageId:e.target.value})}><option value="">{copy.choose}</option>{row.stageId&&!protocol?.stages.some(s=>s.id===row.stageId)&&<option value={row.stageId}>{copy.unknown}: {row.stageId}</option>}{protocol?.stages.map(s=><option key={s.id} value={s.id}>{s.title}</option>)}</select></label>
  <label className="import-results-field">{copy.date}<input disabled={disabled} value={row.date} maxLength={128} placeholder="YYYY-MM-DD" onChange={e=>edit({date:e.target.value})}/></label>
  <label className="import-results-field">{copy.zone}<input disabled={disabled} value={row.timeZone} maxLength={128} placeholder="Europe/Chisinau" onChange={e=>edit({timeZone:e.target.value})}/></label>
  <label className="import-results-field">{copy.visibility}<select disabled={disabled} value={row.visibility} onChange={e=>edit({visibility:e.target.value})}><option value="">{copy.choose}</option>{row.visibility&&row.visibility!=='OWNER_ONLY'&&row.visibility!=='CLIENT_VISIBLE'&&<option value={row.visibility}>{copy.unknown}: {row.visibility}</option>}<option value="OWNER_ONLY">{copy.ownerOnly}</option><option value="CLIENT_VISIBLE">{copy.clientVisible}</option></select></label>
  <div className="import-results-values">{row.scores.slice(0,slotCount).map((value,index)=>{
   const field=fields?.[index],label=field?.label??(fields&&!field?copy.extra:copy.score)+' '+(index+1)
   return <fieldset key={index}><legend>{label}</legend>{field&&<p>{copy.range}: {field.min} — {field.max}</p>}<label className="import-results-field">{copy.score} {index+1}<input disabled={disabled||value===null} inputMode="decimal" autoComplete="off" maxLength={128} value={value??''} onChange={e=>edit(patchScore(row,index,e.target.value))}/></label><label><input type="checkbox" disabled={disabled} checked={value===null} onChange={e=>edit(patchScore(row,index,e.target.checked?null:''))}/>{copy.missing}</label></fieldset>
  })}</div>
 </div>
}