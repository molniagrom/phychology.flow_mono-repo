import type {DraftTemplate} from '@/entities/test-template'
import type {TemplateCopy} from '../model/templateCopy'
import {useScoringPreview,type PreviewRequest} from '../model/useScoringPreview'
export function ScoringPreview({draft,copy,ready,run}:{draft:DraftTemplate;copy:TemplateCopy;ready:boolean;run:PreviewRequest}){
 const {fields,result,error,busy,change,submit}=useScoringPreview(draft,ready,run)
 return <section className="test-templates-scoring"><h3>{copy.syntheticPreview}</h3><p>{copy.syntheticHint} · {copy.revision} {draft.revision}</p>
  {draft.questions.filter(q=>q.type!=='TEXT').map(q=><label key={q.id} className="test-templates-field">{q.prompt}
   {q.type==='SINGLE_CHOICE'?<select disabled={busy||!ready} value={fields[q.id]??''} onChange={e=>change(q.id,e.target.value)}><option value="">{copy.noSyntheticAnswer}</option>{q.options.map((v,i)=><option key={i} value={i}>{v}</option>)}</select>:q.type==='NUMBER'?<input type="number" step="any" min={q.min??undefined} max={q.max??undefined} value={fields[q.id]??''} disabled={busy||!ready} autoComplete="off" onChange={e=>change(q.id,e.target.value)}/>:null}
  </label>)}
  <button type="button" className="button button-outline" disabled={busy||!ready} onClick={()=>void submit()}>{busy?copy.working:copy.calculatePreview}</button>
  {error&&<p role="alert" className="test-templates-error">{copy.previewError}</p>}
  {result?.kind==='SCORED'&&<ul className="test-templates-preview-results" aria-live="polite">{result.scales.map((s,i)=><li key={s.scaleId}>{copy.scale} {i+1} · {s.aggregation==='SUM'?copy.sum:copy.percent}: {s.status==='COMPLETE'?s.value:copy.incompleteScore}{s.status==='INCOMPLETE'&&<ul>{s.missingQuestionIds.map(id=><li key={id}>{draft.questions.find(q=>q.id===id)?.prompt}</li>)}</ul>}</li>)}</ul>}
 </section>
}