import { useId } from 'react'
import type { DraftContent } from '@/entities/test-template'
import type { TemplateCopy } from '../model/templateCopy'

// Fictional local preview: controls have no form submission, network or persisted answer state.
export function TemplatePreview({content,copy}:{content:DraftContent;copy:TemplateCopy}){
 const id=useId()
 return <section className="test-templates-panel test-templates-preview">
   <h3>{content.title || copy.untitled}</h3>
   <p className="test-templates-muted">{copy.previewHint}</p>
   {content.author&&<p>{content.author}</p>}{content.instructions&&<p>{content.instructions}</p>}
   {!content.questions.length&&<p>{copy.previewNone}</p>}
   {content.questions.map((q,i)=><fieldset className="test-templates-preview-field" key={q.id}>
     <legend>{i+1}. {q.prompt || copy.previewBlank}{q.required?' *':''}</legend>
     {q.type==='TEXT'&&<textarea className="test-templates-preview-control" aria-label={q.prompt||copy.previewBlank} rows={3}/>}
     {q.type==='NUMBER'&&<input className="test-templates-preview-control" type="number" step={1} min={q.min??undefined} max={q.max??undefined} aria-label={q.prompt||copy.previewBlank}/>}
     {q.type==='SINGLE_CHOICE'&&q.options.map((option,j)=><label className="test-templates-check" key={j}>
       <input type="radio" name={id+'-'+q.id}/>{option||copy.previewOption}
     </label>)}
   </fieldset>)}
 </section>
}
