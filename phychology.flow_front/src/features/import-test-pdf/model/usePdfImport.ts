import {useEffect,useLayoutEffect,useRef,useState,useCallback} from 'react'
import {type DraftTemplate,type TemplateActor} from '@/entities/test-template'
import {ApiError} from '@/shared/api/http'
import {flushSync} from 'react-dom'
import {importReviewedDraft,readImportedDraft,verifyImportActor,type ReviewedRequest} from '../api/importReviewedDraft'
import {proposePdfDraft,reviewedDraftContent,type PdfDraftProposal,type PdfSourcePage} from './pdfDraftParser'

export function usePdfImport(actor:TemplateActor,verified:boolean,onCreated:(draft:DraftTemplate)=>void,accessBoundary:()=>void){
 const [state,setState]=useState<'idle'|'inspecting'|'range'|'extracting'|'editing'|'review'|'committing'|'uncertain'|'done'|'error'|'retired'|'rejected'|'scan'>('idle')
 const [count,setCount]=useState(0),[start,setStart]=useState(''),[end,setEnd]=useState(''),[progress,setProgress]=useState(0)
 const [pages,setPages]=useState<PdfSourcePage[]>([]),[proposal,setProposal]=useState<PdfDraftProposal|null>(null),[ack,setAck]=useState(false),[checked,setChecked]=useState(false)
 const file=useRef<File|null>(null),pending=useRef<ReviewedRequest|null>(null),controller=useRef<AbortController|null>(null),generation=useRef(0),mounted=useRef(false),lock=useRef(false),picker=useRef(false),pickerUntil=useRef(0)
 const actorRef=useRef(actor),verifiedRef=useRef(verified),boundaryRef=useRef(accessBoundary)
 const createdRef=useRef(onCreated)
 useLayoutEffect(()=>{verifiedRef.current=verified;boundaryRef.current=accessBoundary;createdRef.current=onCreated},[verified,accessBoundary,onCreated])
 const retire=useCallback((hard:boolean)=>{
  generation.current++;controller.current?.abort();controller.current=null;file.current=null;picker.current=false;lock.current=false
  setPages([]);setProposal(null);setAck(false);setChecked(false)
  if(hard)pending.current=null
  setState(pending.current?'uncertain':'retired')
 },[])
 useEffect(()=>{
  mounted.current=true
  const hide=()=>{if(document.hidden)flushSync(()=>retire(false))}
  const focus=()=>{if(!picker.current||performance.now()>pickerUntil.current)flushSync(()=>retire(false))}
  const pagehide=()=>flushSync(()=>retire(true))
  document.addEventListener('visibilitychange',hide);window.addEventListener('focus',focus);window.addEventListener('pagehide',pagehide)
  return()=>{mounted.current=false;controller.current?.abort();file.current=null;pending.current=null;document.removeEventListener('visibilitychange',hide);window.removeEventListener('focus',focus);window.removeEventListener('pagehide',pagehide)}
 },[retire])
 useLayoutEffect(()=>{if(actor.id!==actorRef.current.id||actor.role!==actorRef.current.role){actorRef.current=actor;retire(true);return}if(!verified&&(!picker.current||performance.now()>pickerUntil.current))retire(false)},[actor,verified,retire])
 const active=(gen:number,c:AbortController)=>mounted.current&&generation.current===gen&&!c.signal.aborted&&!document.hidden&&(verifiedRef.current||picker.current&&performance.now()<=pickerUntil.current)&&actorRef.current.id===actor.id&&actorRef.current.role===actor.role
 function begin(allowPicker=false){if(lock.current||document.hidden||!verifiedRef.current&&!allowPicker)return null;lock.current=true;const c=new AbortController();controller.current=c;return{c,gen:generation.current}}
 function finish(gen:number){if(generation.current===gen){controller.current=null;lock.current=false}}
 async function ensure(gen:number,c:AbortController){
  const same=await verifyImportActor(actor,AbortSignal.any([c.signal,AbortSignal.timeout(15_000)]))
  if(!active(gen,c))return false
  if(!same){retire(true);boundaryRef.current();return false}
  return true
 }
 async function selectFile(next:File){
  const job=begin(picker.current);if(!job){picker.current=false;return}
  const {gen,c}=job;setState('inspecting')
  try{
   if(!await ensure(gen,c))return
   const {inspectPdf}=await import('../api/pdfTextWorker')
   const result=await inspectPdf(next,c.signal)
   if(!await ensure(gen,c))return
   file.current=next;setCount(result);setStart(result===1?'1':'');setEnd(result===1?'1':'');setState('range')
  }catch{if(active(gen,c)){file.current=null;setState('error')}}finally{picker.current=false;finish(gen)}
 }
 async function extract(){
  const next=file.current,job=begin();if(!next||!job){if(job)finish(job.gen);return}
  const {gen,c}=job;setState('extracting');setProgress(0)
  try{
   if(!await ensure(gen,c))return
   const {extractPdf}=await import('../api/pdfTextWorker')
   const result=await extractPdf(next,Number(start),Number(end),c.signal,(n,total)=>{if(active(gen,c))setProgress(Math.round(n/total*100))})
   if(!await ensure(gen,c))return
   setPages(result.pages)
   if(!result.pages.some(p=>p.text.trim())){setState('scan');return}
   setProposal(proposePdfDraft(result.pages,Number(start),Number(end)));setState('editing')
  }catch{if(active(gen,c))setState('error')}finally{file.current=null;finish(gen)}
 }
 async function commit(retry=false){
  const job=begin();if(!job)return
  const {gen,c}=job
  if(!retry){const result=proposal&&reviewedDraftContent(proposal);if(!result||!result.ok||!ack){finish(gen);return}
   const {title,author,instructions,questions}=result.content
   pending.current={clientRequestId:crypto.randomUUID(),confirmed:true,title:title.trim(),author:author.trim(),instructions,questions:questions.map(q=>q.type==='SINGLE_CHOICE'?{...q,prompt:q.prompt.trim(),options:q.options.map(v=>v.trim())}:{...q,prompt:q.prompt.trim()})}
   if(new TextEncoder().encode(JSON.stringify(pending.current)).byteLength>256*1024){pending.current=null;setState('rejected');finish(gen);return}
  }
  const body=pending.current
  if(!body||retry&&!checked){finish(gen);return}
  setState('committing');setChecked(false)
  // Retain the exact reviewed request after a lost response; never generate another key.
  let posted=false,received=false
  try{
   if(!await ensure(gen,c))return
   posted=true
   const result=await importReviewedDraft(actor,body,AbortSignal.any([c.signal,AbortSignal.timeout(15_000)]));received=true
   if(!await ensure(gen,c))return
   const draft=await readImportedDraft(actor,result,body,AbortSignal.any([c.signal,AbortSignal.timeout(15_000)]))
   if(!await ensure(gen,c))return
   pending.current=null;setPages([]);setProposal(null);setState('done')
   if(draft)createdRef.current(draft)
  }catch(error){
   if(!active(gen,c))return
   if(error instanceof ApiError&&(error.status===401||error.status===403||error.status===423||error.code==='SESSION_CHANGED')){retire(true);boundaryRef.current();return}
   const definite=posted&&!received&&!retry&&error instanceof ApiError&&[400,409,413,422].includes(error.status)
   if(definite){pending.current=null;setState('rejected')}else{setState('uncertain')}
   setPages([]);setProposal(null)
  }finally{finish(gen)}
 }
 async function check(){const job=begin();if(!job)return;const {gen,c}=job;try{if(await ensure(gen,c))setChecked(true)}catch{if(active(gen,c))setChecked(false)}finally{finish(gen)}}
 function update(next:PdfDraftProposal){setProposal(next);setAck(false)}
 return {state,count,start,end,setStart,setEnd,progress,pages,proposal,update,ack,setAck,checked,selectFile,extract,commit,check,markPicker:()=>{if(state==='idle'){picker.current=true;pickerUntil.current=performance.now()+60_000}},cancelPicker:()=>{picker.current=false},review:()=>{setAck(false);setState('review')},back:()=>{setAck(false);setState('editing')}}
}
