import {useRef,useState,type FormEvent} from 'react'
import {externalInputSchema,type ExternalLink} from '@/entities/test-template'
import {errorCopy,type ActionResult} from '../model/actions'
import type {TemplateCopy} from '../model/templateCopy'
export function ExternalLinkForm({copy,busy,ready,save}:{copy:TemplateCopy;busy:boolean;ready:boolean;save:(input:{title:string;url:string;sourceNote:string})=>Promise<ActionResult<ExternalLink>>}){
 const [title,setTitle]=useState(''),[url,setUrl]=useState(''),[sourceNote,setSourceNote]=useState('')
 const [error,setError]=useState('')
 const lock=useRef(false)
 async function submit(event:FormEvent){
  event.preventDefault();if(lock.current||busy||!ready)return
  const parsed=externalInputSchema.safeParse({title,url,sourceNote})
  if(!parsed.success){setError(copy.invalidLink);return}
  lock.current=true;setError('')
  try{const result=await save(parsed.data);if(result.ok){setTitle('');setUrl('');setSourceNote('')}else setError(errorCopy(copy,result.reason))}finally{lock.current=false}
 }
 return <form className="test-templates-panel test-templates-form" onSubmit={e=>void submit(e)} noValidate aria-busy={busy}>
  <p className="test-templates-muted">{copy.externalIntro}</p>
  <label className="test-templates-field">{copy.name}<input required value={title} maxLength={200} disabled={busy} onChange={e=>setTitle(e.currentTarget.value)}/></label>
  <label className="test-templates-field">{copy.url}<input type="url" required value={url} maxLength={2048} disabled={busy} onChange={e=>setUrl(e.currentTarget.value)}/></label>
  <label className="test-templates-field">{copy.sourceNote}<textarea value={sourceNote} maxLength={500} disabled={busy} rows={2} onChange={e=>setSourceNote(e.currentTarget.value)}/></label>
  {error&&<p role="alert" className="test-templates-error">{error}</p>}<button type="submit" className="button button-gold" disabled={busy||!ready}>{busy?copy.working:copy.saveLink}</button>
 </form>
}
