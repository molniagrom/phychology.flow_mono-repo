import {useLayoutEffect,useRef} from 'react'
import type {Language} from '@/shared/i18n'
import type {ResultHistoryScope,TrendSelection} from '@/entities/result-history'
import {useResultTrend} from '../model/useResultTrend'
import {trendGeometry} from '../model/trendGeometry'
import {resultHistoryCopy} from '../model/copy'
export function ResultTrend({scope,selection,language,close,accessBoundary}:{scope:ResultHistoryScope;selection:TrendSelection;language:Language;close:()=>void;accessBoundary:()=>void}){
 const copy=resultHistoryCopy[language],heading=useRef<HTMLHeadingElement>(null)
 const {state,retry}=useResultTrend(scope,selection,accessBoundary)
 const data=state.kind==='ready'?state.data:null,plot=data?trendGeometry(data):null
 useLayoutEffect(()=>{heading.current?.focus()},[])
 return <section className="result-history-trend">
  <div className="result-history-heading"><h3 tabIndex={-1} ref={heading}>{copy.trend}</h3><button type="button" className="button button-outline" onClick={close}>{copy.closeTrend}</button></div>
  {state.kind!=='retired'&&<p className="result-history-trend-label">{selection.title} · {copy.version} {selection.versionNumber} · {selection.aggregation==='MANUAL'?selection.label:copy.scale+' '+selection.scaleNumber+' · '+(selection.aggregation==='SUM'?copy.sum:copy.percent)}</p>}
  {state.kind==='loading'&&<p role="status" className="result-history-status">{copy.trendLoading}</p>}
  {state.kind==='retired'&&<p role="status" className="result-history-status">{copy.retired}</p>}
  {state.kind==='unavailable'&&<p role="status" className="result-history-status">{copy.trendUnavailable}</p>}
  {state.kind==='error'&&<p role="alert" className="result-history-status">{copy.trendError} <button type="button" className="button button-outline" onClick={retry}>{copy.retry}</button></p>}
  {data&&plot&&<>
   <p role="status" className="result-history-status">{copy.trendPoints}: {data.total}{data.truncated&&<> · {copy.trendTruncated}: {data.items.length}</>}</p>
   {!plot.points.length?<p className="result-history-status">{copy.trendAllMissing}</p>:<>
    <p className="result-history-status">{copy.trendGap}</p>
    <p className="result-history-scroll-hint">{copy.graphScroll}</p>
    <div className="result-history-trend-chart" role="region" aria-label={copy.trendPlot} tabIndex={0}>
     <svg className="result-history-trend-plot" viewBox="0 0 640 260" role="img" aria-label={copy.trendPlot}>
      <path className="result-history-trend-axis" d="M150 20V220H620" fill="none"/>
      {plot.min===plot.max?<text className="result-history-trend-label" x="143" y="120" textAnchor="end">{plot.min?.toFixed(2)}</text>:<><text className="result-history-trend-label" x="143" y="24" textAnchor="end">{plot.max?.toFixed(2)}</text><text className="result-history-trend-label" x="143" y="220" textAnchor="end">{plot.min?.toFixed(2)}</text></>}
      {plot.first===plot.last?<text className="result-history-trend-label" x="385" y="245" textAnchor="middle">{plot.first}</text>:<><text className="result-history-trend-label" x="150" y="245">{plot.first}</text><text className="result-history-trend-label" x="620" y="245" textAnchor="end">{plot.last}</text></>}
      {plot.segments.map((line,i)=><line key={i} className="result-history-trend-line" x1={line.from.x} y1={line.from.y} x2={line.to.x} y2={line.to.y}/>)}
      {plot.points.map(point=><circle key={point.id} className="result-history-trend-point" cx={point.x} cy={point.y} r="4"><title>{point.date}: {point.value}</title></circle>)}
     </svg>
    </div>
   </>}
   <div className="result-history-table-wrap" tabIndex={0} role="region" aria-label={copy.trendTable}>
    <table className="result-history-table result-history-trend-points" aria-label={copy.trendTable}><thead><tr><th scope="col">{copy.date}</th><th scope="col">{copy.trendTime}</th><th scope="col">{copy.score}</th></tr></thead><tbody>
     {data.items.map(point=><tr key={point.source+':'+point.recordId}><td><time dateTime={point.date}>{point.date}</time></td><td>{point.source==='BUILT_IN'?<time dateTime={point.submittedAt}>{point.submittedAt}</time>:<>{point.source==='EXTERNAL_HISTORY'?copy.externalHistoricalSource:point.source==='EXTERNAL_ASSIGNMENT'?copy.externalSource:copy.entered}: <time dateTime={point.enteredAt}>{point.enteredAt}</time></>}</td><td>{point.status==='COMPLETE'?point.value:copy.incomplete}</td></tr>)}
    </tbody></table>
   </div>
  </>}
 </section>
}