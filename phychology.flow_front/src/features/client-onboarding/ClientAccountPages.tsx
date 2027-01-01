import {useEffect,useRef,useState,type FormEvent} from 'react'
import {Link,useNavigate,useLocation} from 'react-router'
import {ApiError} from '@/shared/api/http'
import {clientLoginInput,getClientSession,loginClient,logoutClient,recoverClient,recoverInput,rotateRecovery,rotateInput,type ClientSession} from '@/entities/client-session'
import type {Language} from '@/shared/i18n'
import {clientOnboardingCopy,type ClientCopy} from './copy'
import {ClientPanel,RecoveryOnce} from './components'
import {ClientAssignments} from '@/features/manage-assignments/ClientAssignments'
import {ResultHistory,resultHistoryCopy} from '@/features/result-history'
import {assignmentsCopy} from '@/features/manage-assignments/copy'
import {errorMessage,uncertain} from './errors'
import {usePrivateAction} from './usePrivateAction'
import {IntakeWorkspace} from '@/features/client-intake/ui/IntakeWorkspace'
import {intakeCopy} from '@/features/client-intake/model/copy'
import './clientOnboarding.css'

const path=(target:string,language:Language)=>target+(language==='en'?'?lang=en':'')
function LoginField({value,change,copy,disabled}:{value:string;change:(value:string)=>void;copy:ClientCopy;disabled:boolean}){
 return <label className="client-onboarding-field">{copy.login}<input required autoComplete="username" value={value} onChange={e=>change(e.target.value.toUpperCase())} disabled={disabled}/></label>
}
function PasswordField({value,change,copy,disabled,fresh=false}:{value:string;change:(value:string)=>void;copy:ClientCopy;disabled:boolean;fresh?:boolean}){
 return <label className="client-onboarding-field">{fresh?copy.newPassword:copy.password}<input type="password" required minLength={15} maxLength={128} autoComplete={fresh?'new-password':'current-password'} value={value} onChange={e=>change(e.target.value)} disabled={disabled}/><span className="client-onboarding-muted">{copy.passwordHint}</span></label>
}
export function ClientLoginPage({language}:{language:Language}){
 const copy=clientOnboardingCopy[language],navigate=useNavigate(),action=usePrivateAction()
 const [login,setLogin]=useState(''),[password,setPassword]=useState(''),[error,setError]=useState('')
 useEffect(()=>{
  const clear=()=>{setLogin('');setPassword('')}
  const show=(event:PageTransitionEvent)=>{if(event.persisted)clear()}
  window.addEventListener('pagehide',clear);window.addEventListener('pageshow',show)
  return()=>{window.removeEventListener('pagehide',clear);window.removeEventListener('pageshow',show)}
 },[])
 function submit(e:FormEvent){
  e.preventDefault();const input={login,password}
  if(!clientLoginInput.safeParse(input).success){setError(copy.invalid);return}
  setError('')
  void action.run(async signal=>{
   const signed=await loginClient(input,signal)
   const actual=await getClientSession(signal)
   if(!actual||actual.client.id!==signed.client.id)throw new Error('Session not verified')
   return actual
  },()=>{setLogin('');setPassword('');navigate(path('/client/account',language),{replace:true})},err=>{setPassword('');setError(errorMessage(copy,err))})
 }
 return <ClientPanel title={copy.loginTitle} copy={copy}>
  {error&&<p role="alert" className="client-onboarding-error">{error}</p>}
  <form className="client-onboarding-form" onSubmit={submit}><LoginField value={login} change={setLogin} copy={copy} disabled={action.busy}/><PasswordField value={password} change={setPassword} copy={copy} disabled={action.busy}/><button className="button button-gold" type="submit" disabled={action.busy}>{action.busy?copy.working:copy.signIn}</button></form>
  <div className="client-onboarding-actions"><Link to={path('/client/recovery',language)}>{copy.recover}</Link></div>
 </ClientPanel>
}
export function ClientRecoveryPage({language}:{language:Language}){
 const copy=clientOnboardingCopy[language],navigate=useNavigate(),action=usePrivateAction()
 const [login,setLogin]=useState(''),[oldCode,setOldCode]=useState(''),[password,setPassword]=useState('')
 const [error,setError]=useState(''),[issued,setIssued]=useState<string|null>(null),[unknown,setUnknown]=useState(false)
 const recovering=action.busy||!!issued,cancelRecovery=action.cancel
 useEffect(()=>{
  const clear=()=>{cancelRecovery();setLogin('');setOldCode('');setPassword('');setIssued(null);if(recovering){setUnknown(true);setError(copy.lostRecovery)}}
  const focus=()=>{if(recovering)clear()}
  const visibility=()=>{if(document.visibilityState==='hidden'&&recovering)clear()}
  const show=(event:PageTransitionEvent)=>{if(event.persisted)clear()}
  window.addEventListener('pagehide',clear);window.addEventListener('pageshow',show);window.addEventListener('focus',focus);document.addEventListener('visibilitychange',visibility)
  return()=>{window.removeEventListener('pagehide',clear);window.removeEventListener('pageshow',show);window.removeEventListener('focus',focus);document.removeEventListener('visibilitychange',visibility)}
 },[recovering,cancelRecovery,copy])
 function submit(e:FormEvent){
  e.preventDefault();const input={login,recoveryCode:oldCode,newPassword:password}
  if(!recoverInput.safeParse(input).success){setError(copy.invalid);return}
  setError('')
  void action.run(signal=>recoverClient(input,signal),value=>{setLogin('');setOldCode('');setPassword('');setIssued(value.recoveryCode)},err=>{
   setOldCode('');setPassword('');setError(errorMessage(copy,err,copy.lostRecovery));if(uncertain(err))setUnknown(true)
  })
 }
 return <ClientPanel title={copy.recoveryTitle} copy={copy}>
  {error&&<p role="alert" className="client-onboarding-error">{error}</p>}
  {issued?<RecoveryOnce code={issued} copy={copy} finish={()=>{setIssued(null);navigate(path('/client/login',language),{replace:true})}}/>:
   unknown?<Link className="button button-gold" to={path('/client/login',language)} replace>{copy.continueLogin}</Link>:
    <><p className="client-onboarding-muted">{copy.rotateWarning}</p><form className="client-onboarding-form" onSubmit={submit}>
     <LoginField value={login} change={setLogin} copy={copy} disabled={action.busy}/>
     <label className="client-onboarding-field">{copy.recoveryCode}<input type="password" required autoComplete="off" spellCheck={false} maxLength={22} value={oldCode} onChange={e=>setOldCode(e.target.value)} disabled={action.busy}/></label>
     <PasswordField fresh value={password} change={setPassword} copy={copy} disabled={action.busy}/>
     <button className="button button-gold" type="submit" disabled={action.busy}>{action.busy?copy.working:copy.recoverAction}</button>
    </form><div className="client-onboarding-actions"><Link to={path('/client/login',language)}>{copy.back}</Link></div></>}
 </ClientPanel>
}
type SessionState={kind:'checking'}|{kind:'error'}|{kind:'guest'}|{kind:'ready';session:ClientSession}
export function ClientAccountPage({language}:{language:Language}){
 const copy=clientOnboardingCopy[language],navigate=useNavigate(),action=usePrivateAction()
 const [state,setState]=useState<SessionState>({kind:'checking'}),[epoch,setEpoch]=useState(0)
 const location=useLocation()
 const [offerIntake,setOfferIntake]=useState(()=>location.state?.offerIntake===true)
 const offerChecked=useRef(false)
 useEffect(()=>{if(location.state?.offerIntake===true)navigate(location.pathname+location.search+location.hash,{replace:true,state:null})},[location,navigate])
 const [membership,setMembership]=useState<string|null>(null),[membershipView,setMembershipView]=useState<'assignments'|'history'|'intake'>('assignments')
 const membershipHeading=useRef<HTMLHeadingElement>(null)
 const [rotate,setRotate]=useState(false),[password,setPassword]=useState(''),[error,setError]=useState('')
 const [issued,setIssued]=useState<string|null>(null),[unknown,setUnknown]=useState(false)
 const requestRef=useRef<AbortController|null>(null),phase=useRef<'idle'|'logout'|'rotate'|'once'>('idle'),current=useRef<ClientSession|null>(null)
 useEffect(()=>{
  function check(){
   if(phase.current!=='idle')return
   requestRef.current?.abort()
   const controller=new AbortController();requestRef.current=controller
   current.current=null;setState({kind:'checking'});setMembership(null);setRotate(false);setPassword('');if(offerChecked.current)setOfferIntake(false)
   void getClientSession(controller.signal).then(session=>{
    if(controller.signal.aborted||phase.current!=='idle')return
    offerChecked.current=true;current.current=session;setState(session?{kind:'ready',session}:{kind:'guest'});if(!session)setOfferIntake(false)
   }).catch(()=>{if(!controller.signal.aborted&&phase.current==='idle')setState({kind:'error'})})
  }
  check()
  const visible=()=>{if(document.visibilityState==='visible')check();else if(phase.current==='idle'){requestRef.current?.abort();current.current=null;setState({kind:'checking'});setMembership(null);setRotate(false);setPassword('');if(offerChecked.current)setOfferIntake(false)}}
  window.addEventListener('focus',check);document.addEventListener('visibilitychange',visible)
  const pagehide=()=>{requestRef.current?.abort();current.current=null;setState({kind:'checking'});setMembership(null);setRotate(false);setPassword('');if(offerChecked.current)setOfferIntake(false);setIssued(null);if(phase.current==='rotate'||phase.current==='once'){setUnknown(true);phase.current='once'}else phase.current='idle'}
  window.addEventListener('pagehide',pagehide)
  window.addEventListener('pageshow',check)
  return()=>{requestRef.current?.abort();current.current=null;window.removeEventListener('focus',check);document.removeEventListener('visibilitychange',visible);window.removeEventListener('pagehide',pagehide);window.removeEventListener('pageshow',check)}
 },[epoch])
 const cancelRotation=action.cancel
 useEffect(()=>{
  function retire(){
   if(phase.current!=='rotate'&&phase.current!=='once')return
   cancelRotation();current.current=null;setIssued(null);setUnknown(true);setRotate(false);setPassword('');setError(copy.lostRotation);setState({kind:'checking'});phase.current='once'
  }
  const visibility=()=>{if(document.visibilityState==='hidden')retire()}
  const show=(event:PageTransitionEvent)=>{if(event.persisted)retire()}
  window.addEventListener('focus',retire);document.addEventListener('visibilitychange',visibility);window.addEventListener('pageshow',show)
  // Earlier pagehide handler retires account state; this still cancels the action via usePrivateAction.
  return()=>{window.removeEventListener('focus',retire);document.removeEventListener('visibilitychange',visibility);window.removeEventListener('pageshow',show)}
 },[cancelRotation,copy])
 function start(kind:'logout'|'rotate'){setOfferIntake(false);phase.current=kind;requestRef.current?.abort();current.current=null;setState({kind:'checking'});setMembership(null);setRotate(false);setPassword('');if(offerChecked.current)setOfferIntake(false);setError('')}
 function refresh(){setOfferIntake(false);phase.current='idle';current.current=null;setMembership(null);setState({kind:'checking'});setEpoch(n=>n+1)}
 function logout(){
  const actor=current.current?.client.id
  if(!actor||action.busy||phase.current!=='idle')return
  start('logout')
  void action.run(signal=>logoutClient(actor,signal),()=>{setState({kind:'guest'});navigate(path('/client/login',language),{replace:true})},err=>{setError(errorMessage(copy,err));refresh()})
 }
 function replaceCode(e:FormEvent){
  e.preventDefault();const account=current.current?.client
  if(!account||action.busy||phase.current!=='idle')return
  const input={password,expectedCredentialVersion:account.credentialVersion}
  if(!rotateInput.safeParse(input).success){setError(copy.invalid);return}
  start('rotate')
  void action.run(async signal=>{const rotated=await rotateRecovery(account.id,input,signal);const actual=await getClientSession(signal);if(actual&&actual.client.id!==account.id)throw new Error('Session changed after rotation');return rotated},value=>{phase.current='once';setIssued(value.recoveryCode)},err=>{
   setError(errorMessage(copy,err,copy.lostRotation))
   if(uncertain(err)){phase.current='once';setUnknown(true);return}
   if(err instanceof ApiError&&(err.status===401||err.status===403||err.status===409)){phase.current='once';setUnknown(true);return}
   refresh()
  })
 }
 const session=state.kind==='ready'&&!action.busy?state.session:null
 return <ClientPanel title={copy.account} copy={copy}>
  {error&&<p role="alert" className="client-onboarding-error">{error}</p>}
  {issued?<RecoveryOnce code={issued} copy={copy} finish={()=>{setIssued(null);navigate(path('/client/login',language),{replace:true})}}/>:
   unknown?<Link className="button button-gold" to={path('/client/login',language)} replace>{copy.continueLogin}</Link>:
   <>{state.kind==='checking'&&<p role="status" className="client-onboarding-status">{copy.loading}</p>}
    {state.kind==='error'&&<><p role="alert" className="client-onboarding-error">{copy.failed}</p><button className="button button-outline" type="button" disabled={action.busy} onClick={refresh}>{copy.refresh}</button></>}
    {state.kind==='guest'&&<Link className="button button-gold" to={path('/client/login',language)} replace>{copy.signIn}</Link>}
    {session&&<><p className="client-onboarding-status">{copy.loggedAs}: <strong>{session.client.login}</strong></p><p className="client-onboarding-muted">{copy.accountNotice}</p>
      {session.memberships.length?<>{offerIntake&&!membership&&<div className="client-onboarding-status"><p>{intakeCopy[language].offer}</p>{session.memberships.length===1&&<button className="button button-gold" type="button" onClick={()=>{setOfferIntake(false);setRotate(false);setPassword('');setMembershipView('intake');setMembership(session.memberships[0].id)}}>{intakeCopy[language].open}</button>}<button className="button button-outline" type="button" onClick={()=>setOfferIntake(false)}>{intakeCopy[language].defer}</button></div>}<h2 ref={membershipHeading} tabIndex={-1}>{copy.connected}</h2><ul className="client-onboarding-list">{session.memberships.map((m,index)=><li className="client-onboarding-item" key={m.id}><span>{assignmentsCopy[language].connected} #{index+1}</span><strong>{m.pseudonym}</strong><time dateTime={m.joinedAt}>{copy.joined}: {new Intl.DateTimeFormat(language,{dateStyle:'medium',timeStyle:'short'}).format(new Date(m.joinedAt))}</time>{membership===m.id?(membershipView==='intake'?<IntakeWorkspace key={session.client.id+':'+m.id+':intake'} scope={{role:'CLIENT',actorId:session.client.id,membershipId:m.id}} language={language} verified close={()=>{setMembership(null);membershipHeading.current?.focus()}} accessBoundary={refresh}/>:membershipView==='history'?<ResultHistory key={session.client.id+":"+m.id+":history"} scope={{role:'CLIENT',actorId:session.client.id,membershipId:m.id}} language={language} verified close={()=>{setMembership(null);membershipHeading.current?.focus()}} accessBoundary={refresh}/>:<ClientAssignments key={session.client.id+":"+m.id} actorId={session.client.id} membershipId={m.id} language={language} close={()=>{setMembership(null);membershipHeading.current?.focus()}} accessBoundary={refresh}/>):<><button type="button" className="button button-outline" disabled={!!membership} onClick={()=>{setRotate(false);setPassword('');setMembershipView('assignments');setMembership(m.id)}}>{assignmentsCopy[language].open}</button><button type="button" className="button button-outline" disabled={!!membership} onClick={()=>{setRotate(false);setPassword('');setMembershipView('history');setMembership(m.id)}}>{resultHistoryCopy[language].open}</button><button type="button" className="button button-outline" disabled={!!membership} onClick={()=>{setOfferIntake(false);setRotate(false);setPassword('');setMembershipView('intake');setMembership(m.id)}}>{intakeCopy[language].open}</button></>}</li>)}</ul></>:<p>{copy.noMemberships}</p>}
      {rotate?<form className="client-onboarding-form" onSubmit={replaceCode}><h2>{copy.rotate}</h2><p className="client-onboarding-warning">{copy.rotateWarning}</p><PasswordField value={password} change={setPassword} copy={copy} disabled={action.busy}/><div className="client-onboarding-actions"><button className="button button-gold" type="submit">{copy.rotate}</button><button className="button button-outline" type="button" onClick={()=>{setRotate(false);setPassword('')}}>{copy.back}</button></div></form>:
       <div className="client-onboarding-actions"><button className="button button-outline" type="button" disabled={!!membership} onClick={()=>{setMembership(null);setRotate(true)}}>{copy.rotate}</button><button className="button button-outline" type="button" onClick={logout}>{copy.logout}</button><button className="button button-outline" type="button" disabled={!!membership} onClick={refresh}>{copy.refresh}</button></div>}
    </>}
   </>}
 </ClientPanel>
}
