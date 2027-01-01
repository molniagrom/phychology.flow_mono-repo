import {useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react'
import {useQuery,useQueryClient} from '@tanstack/react-query'
import {SESSION_KEY,PSYCHOLOGIST_LOGOUT_KEY,type SessionUser} from '@/entities/session'
import {clearProtocolCache} from '@/entities/protocol/protocolCache'
import {ApiError} from '@/shared/api/http'
import {
 clientCardsKey,clientCardsOptions,CLIENT_CARD_LIMIT,createClientCard,getClientCard,revokeInvitation,reissueInvitation,
 type ClientCard,type CreateCardInput,type IssuedCard
} from '@/entities/client-card'
import {clearClientCardCache} from '@/entities/client-card/clientCardCache'
import type {Language} from '@/shared/i18n'
import {InvitationEditor,type CreateResult} from './InvitationEditor'
import {InvitationSecret} from './InvitationSecret'
import {PsychAssignments} from '@/features/manage-assignments/PsychAssignments'
import {ResultHistory,resultHistoryCopy} from '@/features/result-history'
import {StageTransitionWorkspace} from '@/features/manage-stage-transition/ui/StageTransitionWorkspace'
import {assignmentsCopy} from '@/features/manage-assignments/copy'
import {clientCardsCopy,type ClientCardsCopy} from '../model/clientCardsCopy'
import {IntakeWorkspace} from '@/features/client-intake/ui/IntakeWorkspace'
import {intakeCopy} from '@/features/client-intake/model/copy'
import '../clientCards.css'

const boundary=(e:unknown):boolean=>e instanceof ApiError&&(e.status===401||e.status===403||(e.status===409&&e.code==='SESSION_CHANGED'))
type Failure='invalid'|'missing'|'failed'|'auth'|'uncertain'|'conflict'|'duplicate'
function why(error:unknown):Failure{
 if(!(error instanceof ApiError))return 'uncertain'
 if(error.code==='CARD_ALREADY_CREATED'&&error.status===409)return 'duplicate'
 if(error.code==='INVITATION_CHANGED'&&error.status===409)return 'conflict'
 if(boundary(error))return 'auth'
 if(error.status===422||error.status===400)return 'invalid'
 if(error.status===404)return 'missing'
 return error.status>=500?'uncertain':'failed'
}
function explain(copy:ClientCardsCopy,failure:Failure){
 switch(failure){
  case 'invalid':return copy.invalid
  case 'missing':return copy.missing
  case 'auth':return copy.authChanged
  case 'duplicate':return copy.duplicate
  case 'conflict':return copy.conflict
  case 'uncertain':return copy.uncertain
  default:return copy.failed
 }
}
function date(language:Language,value:string){return new Intl.DateTimeFormat(language,{dateStyle:'medium',timeStyle:'short'}).format(new Date(value))}
type Change={cardId:string;invitationId:string;kind:'revoke'|'reissue'}
function CardRow({card,copy,language,disabled,confirm,choose,apply,cancel,openAssignments,openHistory,openStage,openIntake}:{
 card:ClientCard;copy:ClientCardsCopy;language:Language;disabled:boolean;confirm:Change|null;
 choose:(change:Change)=>void;apply:(change:Change)=>void;cancel:()=>void;openAssignments:()=>void;openHistory:()=>void;openStage:()=>void;openIntake:()=>void
}){
 const invitation=card.invitation
 const selected=confirm?.cardId===card.id&&confirm.invitationId===invitation.id?confirm:null
 return <li className="client-cards-card">
  <div className="client-cards-card-heading"><h3>{copy.invitation}{card.number}</h3><span className="client-cards-badge">{invitation.status==='ACTIVE'?copy.active:invitation.status==='REVOKED'?copy.revoked:invitation.status==='CONSUMED'?copy.connected:copy.expired}</span></div>
  <dl className="client-cards-meta">
   <div><dt>{copy.protocol}</dt><dd>{card.protocolTitle} · {copy.version} {card.protocolVersionNumber}</dd></div>
   <div><dt>{copy.currentStage}</dt><dd>{card.stageTitle}</dd></div>
   <div><dt>{copy.created}</dt><dd><time dateTime={invitation.createdAt}>{date(language,invitation.createdAt)}</time></dd></div>
   {card.pseudonym&&<div><dt>{copy.pseudonym}</dt><dd>{card.pseudonym}</dd></div>}{invitation.consumedAt&&<div><dt>{copy.connectedAt}</dt><dd><time dateTime={invitation.consumedAt}>{date(language,invitation.consumedAt)}</time></dd></div>}
   {invitation.status!=="CONSUMED"&&<div><dt>{copy.expires}</dt><dd><time dateTime={invitation.expiresAt}>{date(language,invitation.expiresAt)}</time></dd></div>}
   {invitation.revokedAt&&<div><dt>{copy.revokedAt}</dt><dd><time dateTime={invitation.revokedAt}>{date(language,invitation.revokedAt)}</time></dd></div>}
  </dl>
  <div className="client-cards-actions">
   {invitation.status==="CONSUMED"&&<><button type="button" className="button button-gold" disabled={disabled||!!confirm} onClick={openAssignments}>{assignmentsCopy[language].open}</button><button type="button" className="button button-outline" disabled={disabled||!!confirm} onClick={openHistory}>{resultHistoryCopy[language].open}</button><button type="button" className="button button-outline" disabled={disabled||!!confirm} onClick={openStage}>{copy.changeStage}</button><button type="button" className="button button-outline" disabled={disabled||!!confirm} onClick={openIntake}>{intakeCopy[language].open}</button></>}
   {invitation.status==='ACTIVE'&&<button type="button" className="button button-outline" disabled={disabled||!!confirm} onClick={()=>choose({cardId:card.id,invitationId:invitation.id,kind:'revoke'})}>{copy.revoke}</button>}
{invitation.status!=="CONSUMED"&&<button type="button" className="button button-outline" disabled={disabled||!!confirm} onClick={()=>choose({cardId:card.id,invitationId:invitation.id,kind:'reissue'})}>{copy.reissue}</button>}
  </div>
  {selected&&<div className="client-cards-confirm"><p>{selected.kind==='revoke'?copy.confirmRevoke:copy.confirmReissue}</p>
    <div className="client-cards-actions"><button type="button" className="button button-gold" disabled={disabled} onClick={()=>apply(selected)}>{selected.kind==='revoke'?copy.yesRevoke:copy.yesReissue}</button><button type="button" autoFocus className="button button-outline" disabled={disabled} onClick={cancel}>{copy.cancel}</button></div>
  </div>}
 </li>
}

export function ClientCardsWorkspace({actorId,language,verified,retiring}:{actorId:string;language:Language;verified:boolean;retiring:boolean}){
 const copy=clientCardsCopy[language],client=useQueryClient()
 const [page,setPage]=useState(1),[epoch,setEpoch]=useState(0),[editor,setEditor]=useState(false)
 const [assignmentCard,setAssignmentCard]=useState<{id:string;number:number;view:'assignments'|'history'|'intake'}|{id:string;number:number;view:'stage';protocolVersionId:string}|null>(null)
 const [issued,setIssued]=useState<IssuedCard|null>(null),[confirm,setConfirm]=useState<Change|null>(null)
 const [pairBaseline,setPairBaseline]=useState({page:1,updatedAt:0})
 const [lastVerified,setLastVerified]=useState(verified),[pairCheckRequired,setPairCheckRequired]=useState(false)
 const [notice,setNotice]=useState(''),[failure,setFailure]=useState<Failure|null>(null)
 const [checking,setChecking]=useState(false),[busy,setBusy]=useState(false),[unknownChange,setUnknownChange]=useState(false),[checked,setChecked]=useState(false)
 const live=useRef(false),mounted=useRef(false),lock=useRef(false),checkingRef=useRef(false)
 const heading=useRef<HTMLHeadingElement>(null)
 const query=useQuery({...clientCardsOptions(actorId,page,epoch),enabled:verified&&!checking})
 const privacyBlocked=!verified||checking||boundary(query.error)
 const ready=!privacyBlocked&&query.isSuccess&&!query.isFetching
 useLayoutEffect(()=>{live.current=ready;return()=>{live.current=false}},[ready])
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false}},[])
 const recheck=useCallback(async()=>{
  if(checkingRef.current)return
  checkingRef.current=true;live.current=false;setAssignmentCard(null);setIssued(null);setPairCheckRequired(false);setConfirm(null);setNotice('');setChecking(true)
  try{
   await Promise.all([clearClientCardCache(client),clearProtocolCache(client)])
   await client.invalidateQueries({queryKey:SESSION_KEY})
  }finally{
   if(mounted.current&&client.getQueryState(SESSION_KEY)?.status==='success'&&client.getQueryData<SessionUser|null>(SESSION_KEY)?.id===actorId){
    setEpoch(e=>e+1);setChecking(false)
   }
  }
 },[actorId,client])
 useEffect(()=>{
  if(query.isSuccess&&!query.isFetching&&!checking)checkingRef.current=false
  if(boundary(query.error))void recheck()
 },[query.error,query.isSuccess,query.isFetching,checking,recheck])
 const data=ready?query.data:undefined
 const currentAssignmentCard=assignmentCard&&data?.items.find(c=>c.id===assignmentCard.id&&c.invitation.status==="CONSUMED"&&(assignmentCard.view!=='stage'||c.protocolVersionId===assignmentCard.protocolVersionId))
 if(assignmentCard&&data&&!currentAssignmentCard)setAssignmentCard(null)
 if(confirm&&data&&!data.items.some(c=>c.id===confirm.cardId&&c.invitation.id===confirm.invitationId&&c.invitation.status!=='CONSUMED'&&(confirm.kind!=='revoke'||c.invitation.status==='ACTIVE'))){setConfirm(null);setFailure('conflict')}
 useLayoutEffect(()=>{if(failure==='conflict'&&!confirm&&!privacyBlocked)heading.current?.focus()},[failure,confirm,privacyBlocked])
 const currentPairCard=issued&&data?.items.find(c=>c.id===issued.card.id)
 const confirmedRefresh=!!data&&(page!==pairBaseline.page||query.dataUpdatedAt>pairBaseline.updatedAt)
 const pairCurrent=!!issued&&(!confirmedRefresh||!!currentPairCard&&currentPairCard.invitation.id===issued.card.invitation.id&&currentPairCard.invitation.status==='ACTIVE')
 if(lastVerified!==verified){setLastVerified(verified);if(!verified&&issued)setPairCheckRequired(true)}
 if(!verified&&confirm)setConfirm(null)
 if(issued&&(retiring||!pairCurrent||query.isError)){setIssued(null);setPairCheckRequired(false)}
 // A transient same-actor session check hides the raw pair. Only a fresh exact-card read may restore it.
 useEffect(()=>{
  if(privacyBlocked||!pairCheckRequired||!issued)return
  const controller=new AbortController()
  void getClientCard(actorId,issued.card.id,controller.signal).then(card=>{
   if(controller.signal.aborted)return
   const same=client.getQueryData<SessionUser|null>(SESSION_KEY)?.id===actorId&&client.getQueryState(SESSION_KEY)?.fetchStatus==='idle'&&client.isMutating({mutationKey:PSYCHOLOGIST_LOGOUT_KEY,exact:true})===0
   if(!same||card.invitation.id!==issued.card.invitation.id||card.invitation.status!=='ACTIVE'||Date.parse(card.invitation.expiresAt)<=Date.now())setIssued(null)
   setPairCheckRequired(false)
  }).catch(error=>{
   if(controller.signal.aborted)return
   setIssued(null);setPairCheckRequired(false)
   if(boundary(error))void recheck()
  })
  return()=>controller.abort()
 },[privacyBlocked,pairCheckRequired,issued,actorId,client,recheck])
 // Expiring local memory and confirmed server changes retire the pair; it is never written to a cache.
 useEffect(()=>{
  if(!issued)return
  const wait=Math.max(0,Date.parse(issued.card.invitation.expiresAt)-Date.now())
  const timer=window.setTimeout(()=>{setIssued(null);setPairCheckRequired(false);void client.invalidateQueries({queryKey:clientCardsKey(actorId)})},wait)
  return()=>window.clearTimeout(timer)
 },[issued,client,actorId])
 function canAct(){return mounted.current&&live.current&&!checkingRef.current&&client.isMutating({mutationKey:PSYCHOLOGIST_LOGOUT_KEY,exact:true})===0&&
  client.getQueryState(SESSION_KEY)?.fetchStatus==='idle'&&client.getQueryData<SessionUser|null>(SESSION_KEY)?.id===actorId}
 function refresh(){void client.invalidateQueries({queryKey:clientCardsKey(actorId)})}
 async function checkList(){
  if(!verified||checking||busy)return false
  const result=await query.refetch()
  return result.isSuccess&&!boundary(result.error)&&client.getQueryData<SessionUser|null>(SESSION_KEY)?.id===actorId
 }
 function closeEditor(){setEditor(false);heading.current?.focus()}
 function discardPair(){setIssued(null);setPairCheckRequired(false)}
 function closePair(){discardPair();heading.current?.focus()}
 function chooseChange(change:Change){discardPair();setConfirm(change)}
 function changePage(next:number){discardPair();setPage(next)}
 function openEditor(){discardPair();setEditor(true);setFailure(null);setNotice('')}
 async function create(input:CreateCardInput):Promise<CreateResult>{
  if(!canAct()||lock.current)return 'auth'
  lock.current=true;setBusy(true);setNotice('');setFailure(null);setIssued(null)
  try{
   const result=await createClientCard(actorId,input,window.location.origin)
   if(!canAct())return 'uncertain'
   setEditor(false);setPairBaseline({page,updatedAt:query.dataUpdatedAt});setPairCheckRequired(false);setIssued(result);setNotice(copy.createdOk);setPage(1);refresh();heading.current?.focus()
   return 'created'
  }catch(error){
   const reason=why(error)
   if(boundary(error)&&mounted.current)await recheck()
   if(!mounted.current)return 'uncertain'
   if(reason==='duplicate'){setEditor(false);setFailure('duplicate');setPage(1);refresh();heading.current?.focus();return 'duplicate'}
   if(reason==='missing')refresh()
   if(reason==='auth')return 'auth'
   return reason==='conflict'?'failed':reason
  }finally{lock.current=false;if(mounted.current)setBusy(false)}
 }
 async function apply(change:Change){
  if(!canAct()||lock.current||unknownChange)return
  const current=data?.items.find(c=>c.id===change.cardId)
  if(!current||current.invitation.id!==change.invitationId||current.invitation.status==='CONSUMED'){setConfirm(null);setFailure('conflict');refresh();return}
  lock.current=true;setBusy(true);setConfirm(null);setFailure(null);setNotice('');setIssued(null)
  try{
   if(change.kind==='revoke'){
    await revokeInvitation(actorId,change.cardId,change.invitationId)
    if(!canAct()){if(mounted.current){setFailure('uncertain');setUnknownChange(true);setChecked(false)};return}
    setNotice(copy.revokedOk)
   }else{
    const result=await reissueInvitation(actorId,change.cardId,change.invitationId,window.location.origin)
    if(!canAct()){if(mounted.current){setFailure('uncertain');setUnknownChange(true);setChecked(false)};return}
    setPairBaseline({page,updatedAt:query.dataUpdatedAt});setPairCheckRequired(false);setIssued(result);setNotice(copy.reissuedOk)
   }
   refresh();heading.current?.focus()
  }catch(error){
   const reason=why(error)
   if(boundary(error)&&mounted.current)await recheck()
   if(mounted.current){setFailure(reason);if(reason==='uncertain'){setUnknownChange(true);setChecked(false)};if(reason==='conflict'||reason==='missing')refresh()}
  }finally{lock.current=false;if(mounted.current)setBusy(false)}
 }
 const pages=data?Math.min(10000,Math.max(1,Math.ceil(data.total/CLIENT_CARD_LIMIT))):1
 const canCopy=()=>canAct()&&!pairCheckRequired&&pairCurrent&&!!issued&&Date.parse(issued.card.invitation.expiresAt)>Date.now()
 const disabled=!ready||busy||editor||unknownChange||!!assignmentCard
 return <div className="client-cards-workspace">
  <div className="client-cards-heading"><div><h1 ref={heading} tabIndex={-1}>{copy.title}</h1><p className="client-cards-muted">{copy.intro}</p></div><div className="client-cards-actions"><button type="button" className="button button-outline" disabled={busy||privacyBlocked||query.isFetching||!!assignmentCard} onClick={refresh}>{copy.refresh}</button><button type="button" className="button button-gold" disabled={disabled||!!confirm} onClick={openEditor}>{copy.add}</button></div></div>
  <p className="client-cards-warning">{copy.warning}</p>
  {!privacyBlocked&&notice&&<p role="status" className="client-cards-status">{notice}</p>}
  {!privacyBlocked&&failure&&<p role="alert" className="client-cards-error">{explain(copy,failure)}</p>}
  {!privacyBlocked&&unknownChange&&<div className="client-cards-actions">
   <button type="button" className="button button-outline" disabled={busy} onClick={()=>{setChecked(false);void checkList().then(setChecked)}}>{copy.checkList}</button>
   <button type="button" className="button button-outline" disabled={!ready||!checked||busy} onClick={()=>{setUnknownChange(false);setChecked(false)}}>{copy.checked}</button>
  </div>}
  {editor&&<div hidden={privacyBlocked}><InvitationEditor actorId={actorId} copy={copy} verified={verified&&!privacyBlocked} ready={ready} busy={busy} epoch={epoch} create={create} refresh={checkList} close={closeEditor} accessBoundary={()=>void recheck()}/></div>}
  {ready&&!pairCheckRequired&&issued&&pairCurrent&&<InvitationSecret key={issued.card.invitation.id} issued={issued} copy={copy} ready={ready&&!busy} stillAllowed={canCopy} close={closePair}/>}
  {(query.isPending||query.isFetching||checking||!verified||pairCheckRequired)&&<p role="status" className="client-cards-muted">{copy.loading}</p>}
  {verified&&!checking&&query.isError&&!query.isFetching&&<p role="alert" className="client-cards-error">{boundary(query.error)?copy.authChanged:copy.loadError}{' '}<button type="button" className="button button-outline" onClick={()=>{checkingRef.current=false;void query.refetch()}}>{copy.retry}</button></p>}
  {assignmentCard?.view==='assignments'&&<PsychAssignments key={actorId+":"+assignmentCard.id} actorId={actorId} cardId={assignmentCard.id} cardNumber={assignmentCard.number} language={language} verified={ready&&!!currentAssignmentCard&&!retiring} close={()=>{setAssignmentCard(null);heading.current?.focus()}} accessBoundary={()=>void recheck()}/>}
  {assignmentCard?.view==='stage'&&<StageTransitionWorkspace key={actorId+':'+assignmentCard.id+':'+assignmentCard.protocolVersionId} scope={{actorId,cardId:assignmentCard.id,protocolVersionId:assignmentCard.protocolVersionId}} cardNumber={assignmentCard.number} language={language} verified={ready&&!!currentAssignmentCard&&!retiring} close={()=>{setAssignmentCard(null);refresh();heading.current?.focus()}} accessBoundary={()=>void recheck()}/>}
  {assignmentCard?.view==='history'&&ready&&currentAssignmentCard&&!retiring&&<ResultHistory key={actorId+':'+assignmentCard.id} scope={{role:'PSYCHOLOGIST',actorId,cardId:assignmentCard.id}} cardContext={'#'+currentAssignmentCard.number+(currentAssignmentCard.pseudonym?' · '+currentAssignmentCard.pseudonym:'')} language={language} verified close={()=>{setAssignmentCard(null);heading.current?.focus()}} accessBoundary={()=>void recheck()}/>}
  {assignmentCard?.view==='intake'&&ready&&currentAssignmentCard&&!retiring&&<><p className="client-cards-meta">#{currentAssignmentCard.number} · {currentAssignmentCard.pseudonym}</p><IntakeWorkspace key={actorId+':'+assignmentCard.id+':intake'} scope={{role:'PSYCHOLOGIST',actorId,cardId:assignmentCard.id}} language={language} verified close={()=>{setAssignmentCard(null);heading.current?.focus()}} accessBoundary={()=>void recheck()}/></>}
  {data&&!assignmentCard&&<section className="client-cards-panel">
   <p className="client-cards-meta">{copy.total}: {data.total}</p>
   {data.items.length===0?<p>{copy.empty}</p>:<ul className="client-cards-list">
    {data.items.map(card=><CardRow key={card.id} card={card} copy={copy} language={language} disabled={disabled} confirm={confirm} openAssignments={()=>{discardPair();setFailure(null);setNotice('');setAssignmentCard({id:card.id,number:card.number,view:'assignments'})}} openHistory={()=>{discardPair();setFailure(null);setNotice('');setAssignmentCard({id:card.id,number:card.number,view:'history'})}} openStage={()=>{discardPair();setFailure(null);setNotice('');setAssignmentCard({id:card.id,number:card.number,view:'stage',protocolVersionId:card.protocolVersionId})}} openIntake={()=>{discardPair();setFailure(null);setNotice('');setAssignmentCard({id:card.id,number:card.number,view:'intake'})}} choose={chooseChange} apply={change=>void apply(change)} cancel={()=>{setConfirm(null);heading.current?.focus()}}/>)}
   </ul>}
   <div className="client-cards-pagination" role="group" aria-label={copy.page}>
    <button type="button" className="button button-outline" disabled={page===1||busy||!!confirm||editor} onClick={()=>changePage(Math.max(1,page-1))}>{copy.previous}</button>
    <span>{copy.page} {page} / {Math.max(pages,page)}</span>
    <button type="button" className="button button-outline" disabled={page>=pages||busy||!!confirm||editor} onClick={()=>changePage(page+1)}>{copy.next}</button>
   </div>
  </section>}
 </div>
}
