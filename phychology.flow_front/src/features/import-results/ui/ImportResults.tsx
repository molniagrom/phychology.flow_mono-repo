import {useLayoutEffect,useRef,useState,type RefObject} from 'react'
import type {Language} from '@/shared/i18n'
import type {ImportScope,ImportPreviewRow} from '@/entities/result-import'
import {importCopy,type ImportCopy} from '../model/copy'
import {useImportPreview} from '../model/useImportPreview'
import {ImportRowEditor} from './ImportRowEditor'
import './importResults.css'
function issues(row:ImportPreviewRow,copy:ImportCopy){
 const fields:Record<string,string>={source:copy.source,versionId:copy.version,protocolVersionId:copy.protocol,stageId:copy.stage,date:copy.date,timeZone:copy.zone,visibility:copy.visibility}
 return <ul className="import-results-issues">{row.errors.map((issue,index)=><li className="import-results-error" key={'e'+index}>{fields[issue.field]??copy.score+' '+issue.field.slice(5)}: {issue.code==='INVALID_VALUE'?copy.invalidValue:issue.code==='NOT_FOUND'?copy.notFound:issue.code==='OUT_OF_RANGE'?copy.outOfRange:copy.extraScore}</li>)}{row.warnings.map(warning=><li className="import-results-warning" key={warning.scope}>{warning.scope==='WORKBOOK'?copy.duplicateWorkbook:copy.duplicateHistory}</li>)}</ul>
}
export function ImportResults({scope,context,language,close,accessBoundary,pickerLease}:{scope:ImportScope;pickerLease:RefObject<boolean>;context:string;language:Language;close:()=>void;accessBoundary:()=>void}){
 const copy=importCopy[language],model=useImportPreview(scope,accessBoundary,pickerLease)
 const [onlyErrors,setOnlyErrors]=useState(false),[expanded,setExpanded]=useState<number|null>(null)
 const heading=useRef<HTMLHeadingElement>(null),fileInput=useRef<HTMLInputElement>(null)
 const picking=model.state==='picking',busy=model.state!=='idle'&&model.state!=='retired'
 useLayoutEffect(()=>{heading.current?.focus()},[])
 const chooseFile=model.choose
 useLayoutEffect(()=>{const input=fileInput.current,cancel=()=>chooseFile(null);input?.addEventListener('cancel',cancel);return()=>input?.removeEventListener('cancel',cancel)},[chooseFile])
 const data=model.preview,shown=data?.rows.filter(r=>!onlyErrors||r.errors.length>0)??[]
 return <section className="import-results">
  <div className="import-results-heading"><h3 ref={heading} tabIndex={-1}>{copy.title}</h3><button type="button" className="button button-outline" onClick={close}>{copy.close}</button></div>
  {model.state==='retired'?<p role="status">{copy.retired}</p>:<>
   {!picking&&<p>{copy.context}: <strong>{context}</strong></p>}<p className="import-results-warning">{copy.warning}</p>
   <div className="import-results-actions"><button type="button" className="button button-outline" disabled={busy} onClick={()=>void model.download()}>{copy.template}</button></div>
   <div className="import-results-summary" onDragOver={e=>{e.preventDefault()}} onDrop={e=>{e.preventDefault();if(!busy&&e.dataTransfer.files.length===1)model.choose(e.dataTransfer.files[0]);else model.choose(null)}}>
    <label className="import-results-field">{copy.file}<input ref={fileInput} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" disabled={busy&&!picking} onClick={e=>{if(!model.beginPicker())e.preventDefault();else setExpanded(null)}} onChange={e=>{model.choose(e.target.files?.[0]??null);e.currentTarget.value=''}}/></label>
    <p>{copy.fileHint}</p><p>{copy.newFileWarning}</p>{model.selected&&<p role="status">{copy.fileReady}</p>}
    <button type="button" className="button button-gold" disabled={busy||!model.selected} onClick={()=>{setExpanded(null);void model.upload()}}>{data?copy.replace:copy.preview}</button>
   </div>
   {busy&&<p role="status" className="import-results-status">{copy.busy}</p>}
   {model.error&&<p role="alert" className="import-results-error">{model.error==='file'?copy.fileError:copy.requestError}</p>}
   {data&&<>
    <p>{copy.original}</p>
    <div className="import-results-summary" role="status">{copy.ready}: {data.readyCount} · {copy.errors}: {data.errorCount} · {copy.warnings}: {data.warningCount}</div>
    {model.dirty&&<p className="import-results-warning">{copy.stale}</p>}
    <div className="import-results-actions">
     <label className="import-results-filter"><input type="checkbox" checked={onlyErrors} onChange={e=>{setOnlyErrors(e.target.checked);setExpanded(null)}}/>{copy.filter}</label>
     <button type="button" className="button button-outline" disabled={busy||!model.dirty} onClick={()=>void model.validate()}>{copy.validate}</button>
    </div>
    {!shown.length?<p>{copy.empty}</p>:<div className="import-results-rows">{shown.map(original=>{
     const row=model.rows.find(r=>r.rowNumber===original.rowNumber)
     if(!row)return null
     return <details className="import-results-row" key={row.rowNumber} open={expanded===row.rowNumber} onToggle={e=>{if(e.currentTarget.open)setExpanded(row.rowNumber);else setExpanded(old=>old===row.rowNumber?null:old)}}>
      <summary><strong>{copy.row} {row.rowNumber}</strong> · {row.source==='BUILT_IN'?copy.builtIn:row.source==='EXTERNAL'?copy.external:copy.notSelected}{row.date&&<> · {row.date}</>} · {original.errors.length?copy.errors:copy.ready}{original.warnings.length?' · '+copy.warnings:''}</summary>
      {issues(original,copy)}
      {expanded===row.rowNumber&&<ImportRowEditor key={row.rowNumber+':'+row.source} scope={scope} row={row} copy={copy} disabled={busy} edit={patch=>model.edit(row.rowNumber,patch)} accessBoundary={accessBoundary}/>}
     </details>
    })}</div>}
   </>}
  </>}
 </section>
}