import {useLayoutEffect,useRef,useState,type RefObject} from 'react'
import {flushSync} from 'react-dom'
import {ApiError} from '@/shared/api/http'
import {getSession} from '@/entities/session'
import {getClientCard} from '@/entities/client-card'
import {getImportTemplate,previewImportFile,previewImportEdits,validExcelFile,type ImportPreview,type ImportScope,type ImportEditRow,type ImportRawInput} from '@/entities/result-import'
import {editableRows,patchImportRow} from './importDraft'
type Action='downloading'|'uploading'|'validating'
type State='idle'|Action|'picking'|'retired'
const auth=(error:unknown)=>error instanceof ApiError&&(error.status===401||error.status===403||error.code==='SESSION_CHANGED')
export async function verifyImportActor(actorId:string,signal:AbortSignal){const session=await getSession(signal);signal.throwIfAborted();if(session?.id!==actorId)throw new ApiError(401,'SESSION_CHANGED')}
async function verifyPickerScope(scope:ImportScope,signal:AbortSignal){
 await verifyImportActor(scope.actorId,signal)
 const card=await getClientCard(scope.actorId,scope.cardId,signal)
 await verifyImportActor(scope.actorId,signal)
 if(card.id!==scope.cardId||card.invitation.status!=='CONSUMED')throw new ApiError(403,'SESSION_CHANGED')
}
export function useImportPreview(scope:ImportScope,accessBoundary:()=>void,pickerLeaseRef:RefObject<boolean>){
 const [state,setState]=useState<State>('idle'),[preview,setPreview]=useState<ImportPreview|null>(null),[rows,setRows]=useState<ImportEditRow[]>([]),[selected,setSelected]=useState(false)
 const [dirty,setDirty]=useState(false),[error,setError]=useState<'file'|'request'|null>(null)
 const file=useRef<File|null>(null),active=useRef<AbortController|null>(null),retired=useRef(false),boundary=useRef(accessBoundary)
 const pickerCheck=useRef<AbortController|null>(null),leaseTimer=useRef<number|undefined>(undefined),candidate=useRef<File|null>(null),pickerError=useRef(false)
 useLayoutEffect(()=>{boundary.current=accessBoundary},[accessBoundary])
 function clearLease(){
  pickerLeaseRef.current=false
  window.clearTimeout(leaseTimer.current);leaseTimer.current=undefined
 }
 function clearPreview(){file.current=null;candidate.current=null;setPreview(null);setRows([]);setDirty(false);setSelected(false);setError(null)}
 function retire(notify:boolean){
  retired.current=true;active.current?.abort();pickerCheck.current?.abort();clearLease()
  flushSync(()=>{clearPreview();setState('retired')})
  if(notify)boundary.current()
 }
 async function checkPicker(){
  if(retired.current||document.hidden)return
  pickerCheck.current?.abort()
  const check=new AbortController();pickerCheck.current=check
  flushSync(()=>{setState('picking');setSelected(false)})
  try{
   await verifyPickerScope(scope,check.signal)
   if(check.signal.aborted||retired.current||document.hidden)return
   file.current=candidate.current;candidate.current=null
   setSelected(!!file.current);setError(pickerError.current?'file':null);setState('idle')
   // Both return-focus and change/cancel may fire, in either order. Only this short,
   // content-free chooser lease may preserve the shell; every return verifies again.
   window.clearTimeout(leaseTimer.current)
   leaseTimer.current=window.setTimeout(()=>{clearLease()},750)
  }catch{
   if(check.signal.aborted||retired.current)return
   retire(true)
  }finally{if(pickerCheck.current===check)pickerCheck.current=null}
 }
 useLayoutEffect(()=>{
  const focus=()=>{
   if(pickerLeaseRef.current&&!retired.current&&!document.hidden){
    // A late focus after the change must not expose an earlier verified candidate.
    if(file.current&&!candidate.current){candidate.current=file.current;file.current=null}
    void checkPicker();return
   }
   retire(true)
  }
  const hide=()=>retire(false),visibility=()=>{if(document.hidden)hide();else retire(true)},show=(event:PageTransitionEvent)=>{if(event.persisted)retire(true)}
  window.addEventListener('focus',focus);window.addEventListener('pagehide',hide);window.addEventListener('pageshow',show);document.addEventListener('visibilitychange',visibility)
  return()=>{active.current?.abort();pickerCheck.current?.abort();clearLease();candidate.current=null;file.current=null;window.removeEventListener('focus',focus);window.removeEventListener('pagehide',hide);window.removeEventListener('pageshow',show);document.removeEventListener('visibilitychange',visibility)}
 // Actor/card entry is keyed; event handlers use only refs and that exact scope.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[scope.actorId,scope.cardId])
 function beginPicker(){
  if(retired.current||active.current||pickerCheck.current||document.hidden)return false
  clearLease();pickerLeaseRef.current=true;pickerError.current=false
  // Explicitly starting another picker replaces prior local preview. No private rows
  // or selected file remain visible/held while the system dialog is open.
  flushSync(()=>{clearPreview();setState('picking')})
  leaseTimer.current=window.setTimeout(()=>retire(true),5*60*1000);return true
 }
 function choose(candidateFile:File|null){
  if(retired.current||active.current||document.hidden)return
  if(pickerLeaseRef.current||pickerCheck.current){
   candidate.current=candidateFile&&validExcelFile(candidateFile)?candidateFile:null
   pickerError.current=!!candidateFile&&!candidate.current
   file.current=null;void checkPicker();return
  }
  if(!candidateFile){file.current=null;setSelected(false);return}
  clearPreview();candidate.current=validExcelFile(candidateFile)?candidateFile:null;pickerError.current=!candidate.current
  void checkPicker()
 }
 function edit(rowNumber:number,patch:Partial<ImportRawInput>){
  if(retired.current||active.current||pickerCheck.current||document.hidden)return false
  setRows(old=>patchImportRow(old,rowNumber,patch));setDirty(true);setError(null)
 }
 async function run(kind:Action){
  if(retired.current||active.current||pickerCheck.current||document.hidden||state==='picking'||kind==='uploading'&&!file.current||kind==='validating'&&!rows.length)return
  clearLease()
  const controller=new AbortController();active.current=controller;setState(kind);setError(null)
  const signal=controller.signal
  try{
   await verifyImportActor(scope.actorId,signal)
   if(kind==='downloading'){
    const blob=await getImportTemplate(scope,signal);await verifyImportActor(scope.actorId,signal)
    if(signal.aborted||retired.current||document.hidden)return
    const url=URL.createObjectURL(blob)
    try{const anchor=document.createElement('a');anchor.href=url;anchor.download='result-import-template.xlsx';anchor.rel='noreferrer';anchor.click()}finally{window.setTimeout(()=>URL.revokeObjectURL(url),0)}
   }else{
    const result=kind==='uploading'?await previewImportFile(scope,file.current!,signal):await previewImportEdits(scope,rows,signal)
    await verifyImportActor(scope.actorId,signal)
    if(signal.aborted||retired.current||document.hidden)return
    setPreview(result);setRows(editableRows(result));setDirty(false);file.current=null;setSelected(false)
   }
  }catch(error){
   if(signal.aborted||retired.current)return
   if(auth(error)){retire(true);return}
   setError('request')
  }finally{
   if(active.current===controller){active.current=null;if(!retired.current&&!signal.aborted)setState('idle')}
  }
 }
 return {state,preview,rows,selected,dirty,error,beginPicker,choose,edit,download:()=>run('downloading'),upload:()=>run('uploading'),validate:()=>run('validating')}
}