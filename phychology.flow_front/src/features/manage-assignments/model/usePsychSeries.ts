import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {ApiError,ProtocolError} from '@/shared/api/http'
import {compatiblePlan} from './seriesProgress'
import {getSession} from '@/entities/session'
import {getPsychOccurrences,decideOccurrence,occurrenceDecisionInputSchema,type PsychOccurrence,type PsychOccurrenceList,type OccurrenceDecisionInput} from '@/entities/occurrence'

type State={kind:'loading'}|{kind:'error'}|{kind:'retired'}|{kind:'ready';data:PsychOccurrenceList}
type Draft={item:PsychOccurrence;kind:'CANCEL'|'TRANSFER';plannedDate:string;confirm:boolean;requestId:string}
type Pending={item:PsychOccurrence;input:OccurrenceDecisionInput}
type Issue='conflict'|'invalid'|'uncertain'|'failed'
const authBoundary=(error:unknown)=>error instanceof ApiError&&(error.status===401||error.status===403||error.status===404||error.code==='SESSION_CHANGED')
const unknown=(error:unknown)=>!(error instanceof ApiError)||error.status>=500
export function usePsychSeries({actorId,cardId,assignmentId,total,accessBoundary,onChanged}:{actorId:string;cardId:string;assignmentId:string;total:number;accessBoundary:()=>void;onChanged?:()=>void}){
 const [state,setState]=useState<State>({kind:'loading'}),[epoch,setEpoch]=useState(0),[selected,setSelected]=useState<PsychOccurrence|null>(null)
 const [draft,setDraft]=useState<Draft|null>(null),[pending,setPending]=useState<Pending|null>(null),[issue,setIssue]=useState<Issue|null>(null),[checked,setChecked]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState(false),[leaveConfirm,setLeaveConfirm]=useState(false)
 const boundaryRef=useRef(accessBoundary),changedRef=useRef(onChanged),retired=useRef(false),mounted=useRef(false),generation=useRef(0),active=useRef<AbortController|null>(null)
 useLayoutEffect(()=>{boundaryRef.current=accessBoundary;changedRef.current=onChanged},[accessBoundary,onChanged])
 function retire(notify:boolean){
  retired.current=true;generation.current++;active.current?.abort();active.current=null
  setState({kind:'retired'});setSelected(null);setDraft(null);setPending(null);setIssue(null);setChecked(false);setBusy(false);setNotice(false);setLeaveConfirm(false)
  if(notify)boundaryRef.current()
 }
 async function owned(signal:AbortSignal){const session=await getSession(signal);return session?.id===actorId}
 function validData(data:PsychOccurrenceList){if(!compatiblePlan(total,data))throw new ProtocolError();return data}
 useEffect(()=>{
  mounted.current=true;retired.current=false
  const controller=new AbortController();active.current=controller
  const token=++generation.current,valid=()=>mounted.current&&!retired.current&&!controller.signal.aborted&&generation.current===token
  void (async()=>{
   try{
    const data=validData(await getPsychOccurrences(actorId,cardId,assignmentId,controller.signal))
    if(!valid())return
    if(!await owned(controller.signal)){if(valid())retire(true);return}
    if(valid())setState({kind:'ready',data})
   }catch(error){if(!valid())return;if(authBoundary(error)){retire(true);return}setState({kind:'error'})}
   finally{if(active.current===controller)active.current=null}
  })()
  const focus=()=>retire(true),hide=()=>retire(false)
  const visible=()=>{if(document.visibilityState==='hidden')hide();else focus()}
  const show=(event:PageTransitionEvent)=>{if(event.persisted)focus()}
  window.addEventListener('focus',focus);document.addEventListener('visibilitychange',visible);window.addEventListener('pagehide',hide);window.addEventListener('pageshow',show)
  return()=>{mounted.current=false;retired.current=true;controller.abort();active.current?.abort();active.current=null;window.removeEventListener('focus',focus);document.removeEventListener('visibilitychange',visible);window.removeEventListener('pagehide',hide);window.removeEventListener('pageshow',show)}
 // Actor/card/assignment key scopes the panel; callbacks use current refs.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[actorId,cardId,assignmentId,total,epoch])
 function refresh(){
  if(busy||pending||draft||retired.current)return
  setSelected(null);setState({kind:'loading'});setEpoch(n=>n+1)
 }
 function openSubmitted(item:PsychOccurrence){if(state.kind==='ready'&&!retired.current&&!draft&&!pending&&!busy&&state.data.items.some(i=>i.id===item.id&&i.slotNo===item.slotNo&&i.status==='SUBMITTED'))setSelected(item)}
 function closeSubmitted(){setSelected(null)}
 function choose(item:PsychOccurrence,kind:'CANCEL'|'TRANSFER'){
  if(state.kind!=='ready'||state.data.finishedAt||retired.current||draft||pending||busy||selected)return
  const actual=state.data.items.find(i=>i.id===item.id&&i.decisionRevision===item.decisionRevision&&i.status==='MISSED')
  if(!actual||kind==='CANCEL'&&!actual.canCancel||kind==='TRANSFER'&&!actual.transferWindow)return
  setDraft({item:actual,kind,plannedDate:'',confirm:kind==='CANCEL',requestId:crypto.randomUUID()});setIssue(null);setNotice(false)
 }
 function changeDate(plannedDate:string){if(draft&&!draft.confirm&&!busy)setDraft({...draft,plannedDate})}
 function validDraft(value:Draft){
  if(value.kind==='CANCEL')return value.item.canCancel
  const w=value.item.transferWindow
  return !!w&&value.plannedDate>=w.earliestDate&&value.plannedDate<=w.latestDate
 }
 function review(){if(draft&&validDraft(draft))setDraft({...draft,confirm:true});else setIssue('invalid')}
 function back(){if(!busy){setDraft(null);setIssue(null)}}
 function edit(){if(draft&&!busy&&draft.kind==='TRANSFER')setDraft({...draft,confirm:false})}
 async function run<T>(work:(signal:AbortSignal)=>Promise<T>,success:(result:T)=>void,failure:(err:unknown)=>void){
  if(!mounted.current||retired.current||active.current||document.visibilityState==='hidden')return
  const controller=new AbortController(),token=++generation.current;active.current=controller;setBusy(true)
  const valid=()=>mounted.current&&!retired.current&&!controller.signal.aborted&&generation.current===token
  const verify=async()=>{try{return await owned(controller.signal)}catch{return false}}
  try{
   if(!await verify()){if(valid())retire(true);return}
   if(!valid())return
   const result=await work(controller.signal)
   if(!valid())return
   if(!await verify()){if(valid())retire(true);return}
   if(valid())success(result)
  }catch(err){
   if(!valid())return
   if(authBoundary(err)){retire(true);return}
   if(!await verify()){if(valid())retire(true);return}
   if(valid())failure(err)
  }finally{if(active.current===controller){active.current=null;if(valid())setBusy(false)}}
 }
 function refreshAfterFailure(){
  setDraft(null);setPending(null);setChecked(false);setSelected(null);setState({kind:'loading'});setEpoch(n=>n+1)
 }
 function sendDecision(operation:Pending,replay:boolean){
  setIssue(null);setChecked(false);setNotice(false);setLeaveConfirm(false)
  void run(signal=>decideOccurrence(actorId,cardId,assignmentId,operation.item.id,operation.input,signal),result=>{
   setState({kind:'ready',data:validData(result.series)});setDraft(null);setPending(null);setChecked(false);setIssue(null);setNotice(true);changedRef.current?.()
  },err=>{
   if(replay||unknown(err)){setPending(operation);setDraft(null);setIssue('uncertain');return}
   if(err instanceof ApiError&&(err.code==='OCCURRENCE_DECISION_CONFLICT'||err.code==='ASSIGNMENT_FINISHED')){setIssue('conflict');refreshAfterFailure();return}
   if(err instanceof ApiError&&err.code==='OCCURRENCE_TRANSFER_INVALID'){setIssue('invalid');refreshAfterFailure();return}
   setIssue('failed')
  })
 }
 function submit(){
  if(!draft||!draft.confirm||!validDraft(draft)||pending||busy||state.kind!=='ready'||state.data.finishedAt)return
  const current=state.data.items.find(i=>i.id===draft.item.id&&i.decisionRevision===draft.item.decisionRevision&&i.status==='MISSED')
  if(!current){setIssue('conflict');refreshAfterFailure();return}
  const parsed=occurrenceDecisionInputSchema.safeParse({expectedRevision:draft.item.decisionRevision,clientRequestId:draft.requestId,kind:draft.kind,...(draft.kind==='TRANSFER'?{plannedDate:draft.plannedDate}:{})})
  if(!parsed.success){setIssue('invalid');return}
  sendDecision({item:draft.item,input:parsed.data},false)
 }
 function check(){
  if(!pending||busy)return
  setChecked(false)
  void run(signal=>getPsychOccurrences(actorId,cardId,assignmentId,signal),data=>{setState({kind:'ready',data:validData(data)});setIssue('uncertain');setChecked(true)},()=>{setIssue('uncertain');setChecked(false)})
 }
 function replay(){if(pending&&checked&&!busy)sendDecision(pending,true)}
 function discard(){if(pending&&checked&&!busy){setPending(null);setChecked(false);setIssue(null);setLeaveConfirm(false)}}
 function requestLeave(){if(pending&&!busy)setLeaveConfirm(true)}
 function cancelLeave(){setLeaveConfirm(false)}
 return {state,selected,draft,pending,issue,checked,busy,notice,leaveConfirm,requestLeave,cancelLeave,validDate:!!draft&&validDraft(draft),refresh,openSubmitted,closeSubmitted,choose,changeDate,review,edit,back,submit,check,replay,discard}
}
