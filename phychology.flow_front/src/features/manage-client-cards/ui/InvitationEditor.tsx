import {useEffect,useId,useRef,useState,type FormEvent} from 'react'
import {useQuery} from '@tanstack/react-query'
import {protocolPageOptions,PROTOCOLS_LIMIT} from '@/entities/protocol'
import type {CreateCardInput} from '@/entities/client-card'
import {ApiError} from '@/shared/api/http'
import type {ClientCardsCopy} from '../model/clientCardsCopy'

export type CreateResult='created'|'duplicate'|'uncertain'|'invalid'|'missing'|'auth'|'failed'
export function InvitationEditor({actorId,copy,verified,busy,ready,epoch,create,refresh,close,accessBoundary}:{
 actorId:string;copy:ClientCardsCopy;verified:boolean;busy:boolean;ready:boolean;epoch:number;
 create:(input:CreateCardInput)=>Promise<CreateResult>;refresh:()=>Promise<boolean>;close:()=>void;accessBoundary:()=>void
}){
 const id=useId()
 const [page,setPage]=useState(1),[version,setVersion]=useState(''),[stage,setStage]=useState('')
 const [requestId]=useState(()=>crypto.randomUUID())
 const [attempt,setAttempt]=useState<CreateCardInput|null>(null)
 const [outcome,setOutcome]=useState<CreateResult|null>(null),[checked,setChecked]=useState(false)
 const lock=useRef(false),handled=useRef(false)
 const options=protocolPageOptions(actorId,page)
 const protocols=useQuery({...options,queryKey:[...options.queryKey,'client-picker',epoch],enabled:verified})
 useEffect(()=>{
  if(protocols.isSuccess&&!protocols.isFetching)handled.current=false
  if(!handled.current&&protocols.error instanceof ApiError&&
    (protocols.error.status===401||protocols.error.status===403||(protocols.error.status===409&&protocols.error.code==='SESSION_CHANGED'))){
    handled.current=true;accessBoundary()
  }
 },[protocols.error,protocols.isSuccess,protocols.isFetching,accessBoundary])
 const boundary=protocols.error instanceof ApiError&&(protocols.error.status===401||protocols.error.status===403||protocols.error.code==='SESSION_CHANGED')
 const available=verified&&!boundary&&protocols.isSuccess&&!protocols.isFetching
 const selected=available?protocols.data.items.find(p=>p.versionId===version):undefined
 const selectedStage=selected?.stages.some(s=>s.id===stage)??false
 const uncertain=outcome==='uncertain'
 const disabled=busy||!available||uncertain
 const totalPages=available?Math.min(10000,Math.max(1,Math.ceil(protocols.data.total/PROTOCOLS_LIMIT))):1
 function changePage(next:number){setPage(next);setVersion('');setStage('')}
 async function submit(event:FormEvent){
  event.preventDefault()
  if(lock.current||busy||!ready||(uncertain?(!checked||!attempt):(!selected||!selectedStage)))return
  const input=uncertain&&attempt?attempt:{protocolVersionId:version,stageId:stage,clientRequestId:requestId}
  setAttempt(input);lock.current=true;setChecked(false)
  try{const result=await create(input);if(result!=='created'&&result!=='duplicate')setOutcome(result)}finally{lock.current=false}
 }
 async function check(){
  if(lock.current||busy)return
  lock.current=true;setChecked(false)
  try{setChecked(await refresh())}finally{lock.current=false}
 }
 const error=outcome==='uncertain'?copy.uncertainCreate:outcome==='invalid'?copy.invalid:outcome==='missing'?copy.missing:outcome==='auth'?copy.authChanged:outcome==='failed'?copy.failed:''
 return <section className="client-cards-panel" aria-labelledby={id+'-heading'}>
  <div className="client-cards-card-heading"><h2 id={id+'-heading'}>{copy.heading}</h2><button type="button" className="button button-outline" disabled={busy||uncertain} onClick={close}>{copy.cancel}</button></div>
  <form className="client-cards-form" onSubmit={e=>void submit(e)} noValidate aria-busy={busy}>
   <p className="client-cards-muted">{copy.before}</p>
   <div hidden={boundary||!verified}>
    <label className="client-cards-field">{copy.protocol}
     <select autoFocus value={selected?version:''} required disabled={disabled} onChange={e=>{setVersion(e.currentTarget.value);setStage('')}}>
      <option value="">{copy.selectProtocol}</option>
      {available&&(['GLOBAL','PERSONAL'] as const).map(scope=><optgroup key={scope} label={scope==='GLOBAL'?copy.shared:copy.personal}>
       {protocols.data.items.filter(p=>p.scope===scope).map(p=><option key={p.versionId} value={p.versionId}>{p.title} · {copy.version} {p.versionNumber}</option>)}
      </optgroup>)}
     </select>
    </label>
    {available&&!protocols.data.items.length&&<p className="client-cards-muted">{copy.protocolEmpty}</p>}
    <div className="client-cards-pagination" role="group" aria-label={copy.protocol+' '+copy.page}>
     <button type="button" className="button button-outline" disabled={disabled||page===1} onClick={()=>changePage(page-1)}>{copy.previous}</button>
     <span>{copy.page} {page} / {Math.max(page,totalPages)}</span>
     <button type="button" className="button button-outline" disabled={disabled||page>=totalPages} onClick={()=>changePage(page+1)}>{copy.next}</button>
    </div>
    <label className="client-cards-field">{copy.stage}
     <select value={selectedStage?stage:''} required disabled={disabled||!selected} onChange={e=>setStage(e.currentTarget.value)}>
      <option value="">{copy.selectStage}</option>
      {selected?.stages.map(s=><option key={s.id} value={s.id}>{s.title}</option>)}
     </select>
    </label>
   </div>
   {(protocols.isFetching||protocols.isPending)&&<p role="status" className="client-cards-muted">{copy.loading}</p>}
   {protocols.isError&&!protocols.isFetching&&verified&&<p role="alert" className="client-cards-error">{boundary?copy.authChanged:copy.protocolLoadError}{' '}<button type="button" className="button button-outline" onClick={()=>{handled.current=false;void protocols.refetch()}}>{copy.retry}</button></p>}
   {error&&<p className="client-cards-error" role="alert">{error}</p>}
   {uncertain&&<button type="button" className="button button-outline" disabled={busy||!verified} onClick={()=>void check()}>{copy.checkList}</button>}
   <button type="submit" className="button button-gold" disabled={busy||!ready||(uncertain?(!checked||!attempt):(!selected||!selectedStage))}>{busy?copy.creating:uncertain?copy.retrySame:copy.create}</button>
  </form>
 </section>
}
