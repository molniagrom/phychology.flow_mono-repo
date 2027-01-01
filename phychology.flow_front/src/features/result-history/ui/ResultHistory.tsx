import {useLayoutEffect,useRef,useState} from 'react'
import type {Language} from '@/shared/i18n'
import {historyLastPage,type ResultHistoryScope,type TrendSelection} from '@/entities/result-history'
import {useResultHistory} from '../model/useResultHistory'
import {resultHistoryCopy} from '../model/copy'
import {ResultTrend} from './ResultTrend'
import {ManualHistoryEditor,HistoricalRelease,manualResultsCopy} from '@/features/manual-results'
import {ImportResults} from '@/features/import-results/ui/ImportResults'
import {importCopy} from '@/features/import-results/model/copy'
import './resultHistory.css'
export function ResultHistory({scope,language,verified,close,accessBoundary,cardContext}:{scope:ResultHistoryScope;cardContext?:string;language:Language;verified:boolean;close:()=>void;accessBoundary:()=>void}){
 const copy=resultHistoryCopy[language],heading=useRef<HTMLHeadingElement>(null)
 const pickerLease=useRef(false)
 const {state,page,change,retry,suspend}=useResultHistory(scope,verified,accessBoundary,pickerLease)
 const [selection,setSelection]=useState<TrendSelection|null>(null),[manualOpen,setManualOpen]=useState(false),[importOpen,setImportOpen]=useState(false)
 useLayoutEffect(()=>{heading.current?.focus()},[])
 const data=state.kind==='ready'?state.data:null
 const last=data?historyLastPage(data.total,data.limit):1
 return <section className="result-history">
  <div className="result-history-heading"><h2 tabIndex={-1} ref={heading}>{copy.title}</h2><button type="button" className="button button-outline" disabled={manualOpen||importOpen} onClick={close}>{copy.close}</button></div>
  <p className="result-history-warning">{copy.warning}</p>
  {state.kind==='loading'&&<p className="result-history-status" role="status">{copy.loading}</p>}
  {state.kind==='retired'&&<p className="result-history-status" role="status">{copy.retired}</p>}
  {state.kind==='error'&&<p className="result-history-status" role="alert">{copy.error} <button type="button" className="button button-outline" onClick={()=>{setSelection(null);retry()}}>{copy.retry}</button></p>}
  {verified&&manualOpen&&scope.role==='PSYCHOLOGIST'&&state.kind!=='retired'&&<ManualHistoryEditor scope={scope} language={language} close={()=>{setManualOpen(false);retry();heading.current?.focus()}} onSaved={keep=>{if(!keep)setManualOpen(false);retry();if(!keep)heading.current?.focus()}} accessBoundary={accessBoundary}/>}
  {verified&&importOpen&&scope.role==='PSYCHOLOGIST'&&state.kind!=='retired'&&<ImportResults key={scope.actorId+':'+scope.cardId} scope={scope} pickerLease={pickerLease} context={cardContext??scope.cardId} language={language} close={()=>{pickerLease.current=false;setImportOpen(false);retry();heading.current?.focus()}} accessBoundary={accessBoundary}/>}
  {data&&!manualOpen&&!importOpen&&<>
   {scope.role==='PSYCHOLOGIST'&&<><button type="button" className="button button-outline" onClick={()=>{setSelection(null);setManualOpen(true)}}>{manualResultsCopy[language].open}</button><button type="button" className="button button-outline" onClick={()=>{setSelection(null);suspend();setImportOpen(true)}}>{importCopy[language].open}</button></>}
   <p className="result-history-status">{copy.total}: {data.total}</p>
   {!data.items.length?<p className="result-history-status">{copy.empty}</p>:<>
    <p className="result-history-scroll-hint">{copy.scroll}</p>
    <div className="result-history-table-wrap" tabIndex={0} role="region" aria-label={copy.title}>
     <table className="result-history-table" aria-label={copy.title}>
      <thead><tr>{[copy.date,copy.protocol,copy.test,copy.score,copy.interpretation].map(label=><th scope="col" key={label}>{label}</th>)}</tr></thead>
      <tbody>{data.items.map(row=><tr key={row.source+':'+row.recordId}>
       <td><time dateTime={row.date}>{row.date}</time></td>
       <td>{row.protocol.title}<p>{copy.stage}: {row.stage.title}</p></td>
       <td>{row.test.title}<p>{copy.version} {row.test.versionNumber} · {row.source==='BUILT_IN'?(scope.role==='PSYCHOLOGIST'&&'slotNo'in row?copy.occurrence+' '+row.slotNo:copy.builtInSource):row.source==='EXTERNAL_ASSIGNMENT'?(scope.role==='PSYCHOLOGIST'?copy.externalSource+' · '+copy.occurrence+' 1':copy.externalSource):row.source==='EXTERNAL_HISTORY'?copy.externalHistoricalSource:copy.manualSource}{'entrySource' in row&&row.entrySource==='EXCEL_IMPORT'?' · '+copy.excelSource:''}</p></td>
       <td>{row.result.status==='UNSCORED'?copy.unscored:<>
        <ul className="result-history-scores">{row.result.scales.map((scale,index)=><li key={scale.scaleId}>{scale.aggregation==='MANUAL'&&'label' in scale?scale.label:copy.scale+' '+(index+1)+' · '+(scale.aggregation==='SUM'?copy.sum:copy.percent)}: <strong>{scale.status==='COMPLETE'?scale.value:copy.incomplete}</strong> <button type="button" className="button button-outline" onClick={()=>setSelection({versionId:row.test.versionId,scaleId:scale.scaleId,scaleNumber:index+1,title:row.test.title,versionNumber:row.test.versionNumber,aggregation:scale.aggregation,...('label' in scale?{label:scale.label}:{})})} aria-label={copy.showTrend+': '+row.test.title+' '+copy.version+' '+row.test.versionNumber+' '+copy.scale+' '+(index+1)}>{copy.showTrend}</button></li>)}</ul>
        {'visibility' in row.result&&'released' in row.result&&<p>{row.result.visibility==='SCORES_ONLY'?copy.scoresOnly:row.result.visibility==='CLIENT_VISIBLE'?copy.clientVisible:row.result.released?copy.released:row.result.visibility==='OWNER_ONLY'?copy.ownerOnly:copy.awaiting}</p>}
        {scope.role==='PSYCHOLOGIST'&&(row.source==='MANUAL_HISTORY'||row.source==='EXTERNAL_HISTORY')&&'visibility' in row.result&&'released' in row.result&&row.result.visibility==='OWNER_ONLY'&&!row.result.released&&<HistoricalRelease key={row.source+':'+row.recordId} scope={scope} recordId={row.recordId} source={row.source} language={language} refresh={()=>{setSelection(null);retry()}} accessBoundary={accessBoundary}/>}
       </>}</td>
       <td>{copy.unavailable}</td>
      </tr>)}</tbody>
     </table>
    </div></>}
   {selection&&<ResultTrend key={selection.aggregation+':'+selection.versionId+':'+selection.scaleId} scope={scope} selection={selection} language={language} close={()=>{setSelection(null);heading.current?.focus()}} accessBoundary={accessBoundary}/>}
   <div className="result-history-pagination" role="group" aria-label={copy.page}><button type="button" className="button button-outline" disabled={page<=1} onClick={()=>{setSelection(null);change(page-1)}}>{copy.previous}</button><span>{copy.page} {page} / {last}</span><button type="button" className="button button-outline" disabled={page>=last} onClick={()=>{setSelection(null);change(page+1)}}>{copy.next}</button></div>
  </>}
 </section>
}