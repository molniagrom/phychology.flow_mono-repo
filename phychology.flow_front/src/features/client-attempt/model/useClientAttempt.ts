import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {ApiError,ProtocolError} from '@/shared/api/http'
import {getClientSession} from '@/entities/client-session'
import type {BuiltInAssignmentContent} from '@/entities/assignment'
import type {OccurrenceRef} from '@/entities/occurrence'
import {getClientAttempt,startClientAttempt,saveClientAttempt,submitClientAttempt,saveAttemptSchema,sameAnswers,validPinnedAnswers,type ClientAttempt,type SaveAttemptInput} from '@/entities/client-attempt'
import {fieldsFromAnswers,snapshotFromFields,type AnswerFields} from './answerDraft'

type Pending={kind:'start'}|{kind:'save';input:SaveAttemptInput}|{kind:'submit';expectedRevision:number}
type Failure='failed'|'invalid'|'too-large'|'uncertain'|'conflict'|'incomplete'|'unavailable'
type Draft=Extract<ClientAttempt,{status:'DRAFT'}>
type Busy='read'|'start'|'save'|'submit'|null
const authBoundary=(error:unknown)=>error instanceof ApiError&&(error.status===401||error.status===403||error.code==='SESSION_CHANGED')
const unavailable=(error:unknown)=>error instanceof ApiError&&(error.status===404||error.code==='ASSIGNMENT_NOT_OPEN'||error.code==='ASSIGNMENT_FINISHED'||error.code==='OCCURRENCE_NOT_CURRENT'||error.code==='OCCURRENCE_PAUSED')
const ambiguous=(error:unknown)=>!(error instanceof ApiError)||error.status>=500

export function useClientAttempt({actorId,membershipId,assignmentId,content,occurrence,accessBoundary}:{actorId:string;membershipId:string;assignmentId:string;content:BuiltInAssignmentContent;occurrence?:OccurrenceRef;accessBoundary:()=>void}){
 const questions=content.questions
 const [state,setState]=useState<'loading'|'ready'|'error'|'retired'>('loading'),[attempt,setAttempt]=useState<ClientAttempt|null>(null)
 const [fields,setFields]=useState<AnswerFields>({}),[position,setPosition]=useState(0),[busy,setBusy]=useState<Busy>(null)
 const [error,setError]=useState<Failure|null>(null),[pending,setPending]=useState<Pending|null>(null),[checked,setChecked]=useState(false)
 const [conflictLatest,setConflictLatest]=useState<Draft|null>(null),[serverMissing,setServerMissing]=useState<string[]>([])
 const [review,setReview]=useState(false),[confirm,setConfirm]=useState(false),[exitConfirm,setExitConfirm]=useState(false),[exitSaving,setExitSaving]=useState(false)
 const mounted=useRef(false),retired=useRef(false),generation=useRef(0),active=useRef<AbortController|null>(null),boundaryRef=useRef(accessBoundary)
 const autosaveRef=useRef<()=>void>(()=>{})
 useLayoutEffect(()=>{boundaryRef.current=accessBoundary},[accessBoundary])
 const snapshot=snapshotFromFields(questions,fields)
 const missingRequired=questions.filter(q=>q.required&&(snapshot.missingRequired.includes(q.id)||snapshot.invalid.includes(q.id)||serverMissing.includes(q.id))).map(q=>q.id)
 const dirty=attempt?.status==='DRAFT'&&(snapshot.invalid.length>0||!sameAnswers(snapshot.answers,attempt.answers)||position!==attempt.position)
 const editable=state==='ready'&&attempt?.status==='DRAFT'&&!pending&&!conflictLatest&&error!=='conflict'&&!confirm&&!exitSaving&&busy!=='submit'&&busy!=='read'
 const canSubmit=editable&&!dirty&&!busy&&!snapshot.invalid.length&&!missingRequired.length
 const fieldsDisabled=!editable
 function adopt(value:ClientAttempt|null){
  setAttempt(value);setFields(value?.status==='DRAFT'?fieldsFromAnswers(value.answers):{});setPosition(value?.position??0)
  setState('ready');setError(null);setPending(null);setChecked(false);setConflictLatest(null);setServerMissing([]);setReview(false);setConfirm(false);setExitConfirm(false)
 }
 function retire(notify:boolean){
  retired.current=true;generation.current++;active.current?.abort();active.current=null
  setAttempt(null);setFields({});setPosition(0);setState('retired');setBusy(null);setError(null);setPending(null);setChecked(false);setConflictLatest(null);setServerMissing([]);setReview(false);setConfirm(false);setExitConfirm(false);setExitSaving(false)
  if(notify)boundaryRef.current()
 }
 function validAttempt(value:ClientAttempt|null){
  if(value&&(value.assignmentId!==assignmentId||occurrence&&(!("occurrenceId" in value)||value.occurrenceId!==occurrence.occurrenceId||value.slotNo!==occurrence.slotNo)||attempt&&value.id!==attempt.id||value.position>=questions.length||!validPinnedAnswers(value.answers,questions)))throw new ProtocolError()
  return value
 }
 async function verify(signal:AbortSignal){
  const session=await getClientSession(signal)
  return session?.client.id===actorId&&session.memberships.some(m=>m.id===membershipId)
 }
 useEffect(()=>{
  mounted.current=true;retired.current=false
  const controller=new AbortController(),token=++generation.current;active.current=controller
  const valid=()=>mounted.current&&!retired.current&&!controller.signal.aborted&&generation.current===token
  void (async()=>{
   try{
    const result=validAttempt(await getClientAttempt(actorId,membershipId,assignmentId,controller.signal,occurrence))
    if(!valid())return
    if(!await verify(controller.signal)){if(valid())retire(true);return}
    if(valid())adopt(result)
   }catch(err){
    if(!valid())return
    if(authBoundary(err)){retire(true);return}
    if(unavailable(err)){retire(false);setState('error');setError('unavailable');return}
    setState('error');setError('failed')
   }finally{if(active.current===controller)active.current=null}
  })()
  const hide=()=>retire(false)
  const focus=()=>retire(true)
  const visibility=()=>{if(document.visibilityState==='hidden')hide();else focus()}
  const show=(event:PageTransitionEvent)=>{if(event.persisted)focus()}
  window.addEventListener('focus',focus);document.addEventListener('visibilitychange',visibility);window.addEventListener('pagehide',hide);window.addEventListener('pageshow',show)
  return()=>{mounted.current=false;retired.current=true;active.current?.abort();active.current=null;window.removeEventListener('focus',focus);document.removeEventListener('visibilitychange',visibility);window.removeEventListener('pagehide',hide);window.removeEventListener('pageshow',show)}
 // The surrounding membership/assignment panel is keyed by actor + membership + assignment. It remounts on identity change.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[actorId,membershipId,assignmentId,occurrence?.occurrenceId,occurrence?.slotNo])

 /** A response may have committed server state even if it is lost. Always verify the current actor before using it. */
 async function run(phase:Exclude<Busy,null>,work:(signal:AbortSignal)=>Promise<ClientAttempt|null>,success:(result:ClientAttempt|null)=>void,failure:(error:unknown)=>void){
  if(!mounted.current||retired.current||active.current||document.visibilityState==='hidden')return false
  const controller=new AbortController(),token=++generation.current;active.current=controller;setBusy(phase)
  const valid=()=>mounted.current&&!retired.current&&!controller.signal.aborted&&generation.current===token
  async function stillOwned(){
   try{return await verify(controller.signal)}catch{return false}
  }
  try{
   const result=validAttempt(await work(controller.signal))
   if(!valid())return false
   if(!await stillOwned()){if(valid())retire(true);return false}
   if(!valid())return false
   success(result);return true
  }catch(err){
   if(!valid())return false
   if(authBoundary(err)){retire(true);return false}
   if(unavailable(err)){retire(false);setState('error');setError('unavailable');return false}
   if(!await stillOwned()){if(valid())retire(true);return false}
   if(valid())failure(err)
   return false
  }finally{if(active.current===controller){active.current=null;if(valid())setBusy(null)}}
 }
 function failWrite(operation:Pending,err:unknown,replay:boolean){
  setChecked(false);setConfirm(false)
  if(replay||ambiguous(err)){setPending(operation);setError('uncertain');return}
  if(err instanceof ApiError&&err.code==='ATTEMPT_CONFLICT'){setConflictLatest(null);setPending(null);setError('conflict');return}
  if(err instanceof ApiError&&err.code==='ATTEMPT_INCOMPLETE'){
   setServerMissing(Object.keys(err.fields).filter(id=>questions.some(q=>q.id===id&&q.required)))
   setPending(null);setError('incomplete');setReview(true);return
  }
  setPending(null);setError(err instanceof ApiError&&err.status===413?'too-large':err instanceof ApiError&&err.status===422?'invalid':'failed')
 }
 function acceptSaved(value:ClientAttempt|null){
  if(!value||value.status!=='DRAFT')throw new ProtocolError()
  setAttempt(value);setState('ready');setPending(null);setError(null);setChecked(false);setConflictLatest(null);setServerMissing([])
  // Do not replace local fields: newer edits during an in-flight save remain unsaved.
 }
 function runOperation(operation:Pending,replay=false){
  setError(null);setChecked(false);setConfirm(false)
  if(operation.kind==='start')return run('start',signal=>startClientAttempt(actorId,membershipId,assignmentId,signal,occurrence),adopt,err=>failWrite(operation,err,replay))
  if(operation.kind==='save')return run('save',signal=>saveClientAttempt(actorId,membershipId,assignmentId,operation.input,signal,occurrence),acceptSaved,err=>failWrite(operation,err,replay))
  return run('submit',signal=>submitClientAttempt(actorId,membershipId,assignmentId,operation.expectedRevision,signal,occurrence),adopt,err=>failWrite(operation,err,replay))
 }
 function start(){if(state==='ready'&&!attempt&&!pending&&!busy&&!active.current)void runOperation({kind:'start'})}
 function buildInput(base:Draft,values:AnswerFields,at:number){
  const data=snapshotFromFields(questions,values)
  if(data.invalid.length){setError('invalid');return null}
  const candidate={expectedRevision:base.revision,position:at,answers:data.answers}
  if(new TextEncoder().encode(JSON.stringify(candidate)).byteLength>256*1024){setError('too-large');return null}
  const parsed=saveAttemptSchema.safeParse(candidate)
  if(!parsed.success){setError('invalid');return null}
  return parsed.data
 }
 async function saveAt(base:Draft,values:AnswerFields,at:number){
  if(active.current||retired.current)return false
  const input=buildInput(base,values,at)
  if(!input)return false
  if(sameAnswers(input.answers,base.answers)&&at===base.position){setError(null);return true}
  return runOperation({kind:'save',input})
 }
 async function saveDraft(exit=false){
  if(!attempt||attempt.status!=='DRAFT'||pending||conflictLatest||error==='conflict'||busy)return false
  if(exit)setExitSaving(true)
  try{return await saveAt(attempt,fields,position)}
  finally{if(mounted.current&&!retired.current)setExitSaving(false)}
 }
 function edit(questionId:string,value:string){
  if(!editable||!questions.some(q=>q.id===questionId))return
  setFields(old=>({...old,[questionId]:value}));setServerMissing(old=>old.filter(id=>id!==questionId))
  if(error&&!pending&&!conflictLatest)setError(null)
 }
 function move(next:number,skip=false){
  if(!editable||busy||!attempt||attempt.status!=='DRAFT'||next<0||next>=questions.length)return
  const values=skip?{...fields,[questions[position].id]:''}:fields
  if(skip)setFields(values)
  setPosition(next);setReview(false);setConfirm(false);void saveAt(attempt,values,next)
 }
 function skipCurrent(){
  if(!editable||busy||!attempt||attempt.status!=='DRAFT')return
  if(position<questions.length-1){move(position+1,true);return}
  const values={...fields,[questions[position].id]:''};setFields(values);setReview(true);void saveAt(attempt,values,position)
 }
 function openReview(){
  if(!editable||busy)return
  setReview(true);setConfirm(false)
  if(dirty&&attempt?.status==='DRAFT')void saveAt(attempt,fields,position)
 }
 function requestSubmit(){if(canSubmit&&review)setConfirm(true)}
 function submit(){
  if(!confirm||!attempt||attempt.status!=='DRAFT'||dirty||busy||pending||missingRequired.length||snapshot.invalid.length)return
  void runOperation({kind:'submit',expectedRevision:attempt.revision})
 }
 function reload(){
  if(busy||active.current||retired.current)return
  if(!pending&&error!=='conflict'){setState('loading');setError(null)}
  void run('read',signal=>getClientAttempt(actorId,membershipId,assignmentId,signal,occurrence),latest=>{
   if(latest?.status==='SUBMITTED'){adopt(latest);return}
   if(pending){
    if(pending.kind==='start'){if(latest)adopt(latest);else{setChecked(true);setState('ready')}return}
    if(!latest){retire(false);setState('error');setError('unavailable');return}
    if(pending.kind==='save'){
     const input=pending.input
     if((latest.revision===input.expectedRevision||latest.revision===input.expectedRevision+1)&&latest.position===input.position&&sameAnswers(latest.answers,input.answers)){
      acceptSaved(latest);return
     }
     if(latest.revision===input.expectedRevision){setAttempt(latest);setChecked(true);return}
    }else if(latest.revision===pending.expectedRevision){setAttempt(latest);setChecked(true);return}
    setPending(null);setChecked(false);setConflictLatest(latest);setError('conflict');setConfirm(false);return
   }
   if(error==='conflict'){
    if(latest){setConflictLatest(latest);setChecked(false);setError('conflict')}
    else{retire(false);setState('error');setError('unavailable')}
    return
   }
   adopt(latest)
  },()=>{if(pending||error==='conflict')setChecked(false);else{setState('error');setError('failed')}})
 }
 function replay(){if(pending&&checked&&!busy)void runOperation(pending,true)}
 function useLatest(){if(conflictLatest&&!busy)adopt(conflictLatest)}
 function reapply(){
  if(!conflictLatest||busy)return
  const latest=conflictLatest
  const input=buildInput(latest,fields,position)
  if(!input){setError('conflict');return}
  setAttempt(latest);setConflictLatest(null);setError(null);setPending(null);setReview(false);setConfirm(false)
  void runOperation({kind:'save',input})
 }
 useLayoutEffect(()=>{autosaveRef.current=()=>{void saveDraft()} })
 useEffect(()=>{
  if(!editable||!dirty||busy||error||snapshot.invalid.length||review||confirm)return
  const timer=window.setTimeout(()=>autosaveRef.current(),700)
  return()=>window.clearTimeout(timer)
 },[editable,dirty,busy,error,fields,position,snapshot.invalid.length,review,confirm])
 return {
  state,attempt,fields,position,busy,error,pending:!!pending,checked,conflictLatest,review,confirm,exitConfirm,exitSaving,
  dirty:!!dirty,fieldsDisabled,editable,canSubmit,answered:snapshot.answers.length,invalid:snapshot.invalid,missingRequired,
  start,edit,move,skipCurrent,openReview,requestSubmit,submit,saveDraft,reload,replay,useLatest,reapply,
  cancelConfirmation:()=>setConfirm(false),cancelExit:()=>setExitConfirm(false),
  requestExit:()=>{if(dirty||pending||conflictLatest||error==='conflict'){setExitConfirm(true);return false}return true},
 }
}
