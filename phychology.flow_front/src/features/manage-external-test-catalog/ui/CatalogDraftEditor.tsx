import {useState,type FormEvent} from 'react'
import {catalogContentSchema,type CatalogDraft} from '@/entities/external-test-catalog'
import type {CatalogCopy} from '../model/copy'
import type {useExternalCatalog} from '../model/useExternalCatalog'
type Model=Pick<ReturnType<typeof useExternalCatalog>,'write'>
const button='button button-outline',primary='button button-gold'
export function DraftEditor({draft,model,copy,disabled,close}:{draft:CatalogDraft|null;model:Model;copy:CatalogCopy;disabled:boolean;close:()=>void}){
 const [title,setTitle]=useState(draft?.title??''),[url,setUrl]=useState(draft?.url??''),[note,setNote]=useState(draft?.sourceNote??'')
 const [invalid,setInvalid]=useState(false),[confirm,setConfirm]=useState(false)
 const parsed=catalogContentSchema.safeParse({title,url,sourceNote:note})
 const dirty=!draft||title!==draft.title||url!==draft.url||note!==draft.sourceNote
 function save(e:FormEvent){e.preventDefault();if(disabled||!parsed.success){setInvalid(true);return}setInvalid(false)
  model.write(draft?{kind:'PATCH',id:draft.id,input:{clientRequestId:crypto.randomUUID(),expectedRevision:draft.revision,expectedBaseVersionId:draft.baseVersionId,...parsed.data}}:{kind:'CREATE',input:{clientRequestId:crypto.randomUUID(),...parsed.data}})}
 return <div className="catalog-panel"><h3>{draft?copy.draft:copy.create}</h3><form className="catalog-panel" onSubmit={save} noValidate>
  <label>{copy.title}<input value={title} maxLength={200} required disabled={disabled||confirm} onChange={e=>setTitle(e.currentTarget.value)}/></label>
  <label>{copy.url}<input type="url" value={url} maxLength={2048} required disabled={disabled||confirm} onChange={e=>setUrl(e.currentTarget.value)}/></label>
  <label>{copy.note}<textarea value={note} maxLength={500} rows={2} disabled={disabled||confirm} onChange={e=>setNote(e.currentTarget.value)}/></label>
  <div className="catalog-card"><span>{copy.preview}</span><div className="catalog-cover" aria-hidden="true">◇</div><strong>{title||copy.title}</strong>{parsed.success&&<p>{new URL(parsed.data.url).hostname}</p>}</div>
  {invalid&&<p role="alert" className="catalog-error">{copy.invalid}</p>}
  <div className="catalog-actions"><button className={primary} disabled={disabled||confirm||!dirty} type="submit">{copy.saveDraft}</button>
  {draft&&<button className={button} type="button" disabled={disabled||confirm||dirty} onClick={()=>setConfirm(true)}>{copy.publish}</button>}<button className={button} type="button" disabled={disabled||confirm} onClick={()=>{if(!dirty||window.confirm(copy.discardDraft))close()}}>{copy.close}</button></div>
 </form>{draft&&confirm&&<div className="catalog-warning"><p>{copy.confirmPublish}</p><p>{draft.title} · {draft.url}</p><div className="catalog-actions"><button className={primary} type="button" disabled={disabled||dirty} onClick={()=>{setConfirm(false);model.write({kind:'PUBLISH',id:draft.id,input:{clientRequestId:crypto.randomUUID(),expectedRevision:draft.revision,expectedBaseVersionId:draft.baseVersionId}})}}>{copy.confirm}</button><button className={button} type="button" disabled={disabled} onClick={()=>setConfirm(false)}>{copy.cancel}</button></div></div>}
 </div>
}
