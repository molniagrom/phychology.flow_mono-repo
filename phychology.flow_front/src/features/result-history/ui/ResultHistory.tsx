import {useLayoutEffect,useRef,useState} from 'react'
import type {Language} from '@/shared/i18n'
import {historyLastPage,type ResultHistoryScope,type TrendSelection} from '@/entities/result-history'
import {useResultHistory} from '../model/useResultHistory'
import {resultHistoryCopy} from '../model/copy'
import {ResultTrend} from './ResultTrend'
import './resultHistory.css'
export function ResultHistory({scope,language,verified,close,accessBoundary}:{scope:ResultHistoryScope;language:Language;verified:boolean;close:()=>void;accessBoundary:()=>void}){
 const copy=resultHistoryCopy[language],heading=useRef<HTMLHeadingElement>(null)
 const {state,page,change,retry}=useResultHistory(scope,verified,accessBoundary)
 const [selection,setSelection]=useState<TrendSelection|null>(null)
 useLayoutEffect(()=>{heading.current?.focus()},[])
 const data=state.kind==='ready'?state.data:null
 const last=data?historyLastPage(data.total,data.limit):1
 return <section className="result-history">
  <div className="result-history-heading"><h2 tabIndex={-1} ref={heading}>{copy.title}</h2><button type="button" className="button button-outline" onClick={close}>{copy.close}</button></div>
  <p className="result-history-warning">{copy.warning}</p>
  {state.kind==='loading'&&<p className="result-history-status" role="status">{copy.loading}</p>}
  {state.kind==='retired'&&<p className="result-history-status" role="status">{copy.retired}</p>}
  {state.kind==='error'&&<p className="result-history-status" role="alert">{copy.error} <button type="button" className="button button-outline" onClick={()=>{setSelection(null);retry()}}>{copy.retry}</button></p>}
  {data&&<>
   <p className="result-history-status">{copy.total}: {data.total}</p>
   {!data.items.length?<p className="result-history-status">{copy.empty}</p>:<>
    <p className="result-history-scroll-hint">{copy.scroll}</p>
    <div className="result-history-table-wrap" tabIndex={0} role="region" aria-label={copy.title}>
     <table className="result-history-table" aria-label={copy.title}>
      <thead><tr>{[copy.date,copy.protocol,copy.test,copy.score,copy.interpretation].map(label=><th scope="col" key={label}>{label}</th>)}</tr></thead>
      <tbody>{data.items.map(row=><tr key={row.attemptId}>
       <td><time dateTime={row.date}>{row.date}</time></td>
       <td>{row.protocol.title}<p>{copy.stage}: {row.stage.title}</p></td>
       <td>{row.test.title}<p>{copy.version} {row.test.versionNumber} · {copy.occurrence} {row.slotNo}</p></td>
       <td>{row.result.status==='UNSCORED'?copy.unscored:<>
        <ul className="result-history-scores">{row.result.scales.map((scale,index)=><li key={scale.scaleId}>{copy.scale} {index+1} · {scale.aggregation==='SUM'?copy.sum:copy.percent}: <strong>{scale.status==='COMPLETE'?scale.value:copy.incomplete}</strong> <button type="button" className="button button-outline" onClick={()=>setSelection({versionId:row.test.versionId,scaleId:scale.scaleId,scaleNumber:index+1,title:row.test.title,versionNumber:row.test.versionNumber,aggregation:scale.aggregation})} aria-label={copy.showTrend+': '+row.test.title+' '+copy.version+' '+row.test.versionNumber+' '+copy.scale+' '+(index+1)}>{copy.showTrend}</button></li>)}</ul>
        {'visibility' in row.result&&'released' in row.result&&<p>{row.result.visibility==='SCORES_ONLY'?copy.scoresOnly:row.result.released?copy.released:copy.awaiting}</p>}
       </>}</td>
       <td>{copy.unavailable}</td>
      </tr>)}</tbody>
     </table>
    </div></>}
   {selection&&<ResultTrend key={selection.versionId+':'+selection.scaleId} scope={scope} selection={selection} language={language} close={()=>{setSelection(null);heading.current?.focus()}} accessBoundary={accessBoundary}/>}
   <div className="result-history-pagination" role="group" aria-label={copy.page}><button type="button" className="button button-outline" disabled={page<=1} onClick={()=>{setSelection(null);change(page-1)}}>{copy.previous}</button><span>{copy.page} {page} / {last}</span><button type="button" className="button button-outline" disabled={page>=last} onClick={()=>{setSelection(null);change(page+1)}}>{copy.next}</button></div>
  </>}
 </section>
}