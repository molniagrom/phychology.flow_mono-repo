import {useEffect,useState,type FormEvent} from 'react'
import {Link,useLocation,useNavigate} from 'react-router'
import {checkInvitePreview,INVITE_TOKEN} from '@/entities/client-card'
import {acceptExistingClient,acceptNewClient,clientLoginInput,getClientSession,invitationCodeSchema,loginClient,passwordSchema,prepareClient,pseudonymSchema,type ClientSession,type PreparedClient} from '@/entities/client-session'
import type {Language} from '@/shared/i18n'
import {clientOnboardingCopy,type ClientCopy} from './copy'
import {ClientPanel,SecretValue,StepHeading} from './components'
import {errorMessage,uncertain} from './errors'
import {usePrivateAction} from './usePrivateAction'
import './clientOnboarding.css'

const path=(target:string,language:Language)=>target+(language==='en'?'?lang=en':'')
function readToken(hash:string){const raw=hash.slice(1);return INVITE_TOKEN.test(raw)?raw:null}
type Branch='choice'|'new'|'existing'|'unknown'
export function ClientInvitePage({language}:{language:Language}){
 const location=useLocation(),navigate=useNavigate(),copy=clientOnboardingCopy[language]
 const [seen,setSeen]=useState(location.hash),[token,setToken]=useState(()=>readToken(location.hash))
 if(location.hash!==seen){setSeen(location.hash);if(location.hash)setToken(readToken(location.hash))}
 useEffect(()=>{if(location.hash)navigate(path('/invite',language),{replace:true})},[location.hash,language,navigate])
 useEffect(()=>{const clear=()=>setToken(null);const show=(e:PageTransitionEvent)=>{if(e.persisted)clear()};window.addEventListener('pagehide',clear);window.addEventListener('pageshow',show);return()=>{window.removeEventListener('pagehide',clear);window.removeEventListener('pageshow',show)}},[])
 return <ClientPanel title={copy.invite} copy={copy}>{token?<InviteFlow key={token} token={token} language={language} copy={copy}/>:<p role="alert">{copy.unavailable}</p>}</ClientPanel>
}
function InviteFlow({token,language,copy}:{token:string;language:Language;copy:ClientCopy}){
 const navigate=useNavigate(),action=usePrivateAction()
 const [preview,setPreview]=useState<'loading'|'available'|'unavailable'>('loading')
 const [branch,setBranch]=useState<Branch>('choice'),[code,setCode]=useState(''),[prepared,setPrepared]=useState<PreparedClient|null>(null)
 const [saved,setSaved]=useState(false),[alias,setAlias]=useState(''),[password,setPassword]=useState(''),[login,setLogin]=useState('')
 const [existing,setExisting]=useState<ClientSession|null>(null),[error,setError]=useState(''),[expired,setExpired]=useState(false)
 useEffect(()=>{
  const controller=new AbortController()
  void checkInvitePreview(token,controller.signal).then(status=>{if(!controller.signal.aborted)setPreview(status)})
  return()=>controller.abort()
 },[token])
 useEffect(()=>{
  if(!prepared)return
  const timer=window.setTimeout(()=>{setPrepared(null);setSaved(false);setPassword('');setExpired(true)},Math.max(0,Date.parse(prepared.expiresAt)-Date.now()))
  return()=>window.clearTimeout(timer)
 },[prepared])
 function reset(branch:Branch){
  setBranch(branch);setCode('');setPrepared(null);setSaved(false);setAlias('');setPassword('');setLogin('');setExisting(null);setError('');setExpired(false)
 }
 function complete(){reset('choice');navigate(path('/client/account',language),{replace:true,state:{offerIntake:true}})}
 function prepare(e:FormEvent){
  e.preventDefault();if(!invitationCodeSchema.safeParse(code).success){setError(copy.invalid);return}
  setError('');setPrepared(null);setSaved(false);setPassword('');setExpired(false)
  void action.run(signal=>prepareClient(token,code,signal),value=>{
   if(Date.parse(value.expiresAt)<=Date.now()){setExpired(true);return}
   setPrepared(value)
  },err=>setError(errorMessage(copy,err,copy.lostPrepare)))
 }
 function submitNew(e:FormEvent){
  e.preventDefault()
  if(!prepared||!saved||Date.parse(prepared.expiresAt)<=Date.now()||!pseudonymSchema.safeParse(alias).success||!passwordSchema.safeParse(password).success){setError(copy.invalid);return}
  const input={code,setupToken:prepared.setupToken,pseudonym:alias,password}
  setError('')
  void action.run(async signal=>{const accepted=await acceptNewClient(token,input,signal);const actual=await getClientSession(signal);if(!actual||actual.client.id!==accepted.client.id||actual.client.login!==accepted.client.login)throw new Error('Session not verified');return actual},value=>{
   if(value.client.login!==prepared.login){reset('unknown');setError(copy.lostAccept);return}
   complete()
  },err=>{
   if(uncertain(err)){reset('unknown');setError(copy.lostAccept)}
   else{setPassword('');setError(errorMessage(copy,err));if(err instanceof Error&&'status' in err&&err.status===404){setPrepared(null);setSaved(false)}}
  })
 }
 function signIn(e:FormEvent){
  e.preventDefault();const input={login,password}
  if(!clientLoginInput.safeParse(input).success){setError(copy.invalid);return}
  setError('')
  void action.run(async signal=>{
   const signed=await loginClient(input,signal)
   const actual=await getClientSession(signal)
   if(!actual||actual.client.id!==signed.client.id)throw new Error('Session not verified')
   return actual
  },value=>{setExisting(value);setPassword('')},err=>{setPassword('');setError(errorMessage(copy,err))})
 }
 function submitExisting(e:FormEvent){
  e.preventDefault()
  if(!existing||!invitationCodeSchema.safeParse(code).success||!pseudonymSchema.safeParse(alias).success){setError(copy.invalid);return}
  const actor=existing.client.id,input={code,pseudonym:alias}
  setError('')
  void action.run(async signal=>{
   const actual=await getClientSession(signal)
   if(!actual||actual.client.id!==actor)return null
   const accepted=await acceptExistingClient(token,actor,input,signal)
   const latest=await getClientSession(signal)
   if(!latest||latest.client.id!==accepted.client.id||latest.client.login!==accepted.client.login)throw new Error('Session not verified')
   return latest
  },value=>{if(value)complete();else{setExisting(null);setError(copy.changed)}},err=>{
   if(uncertain(err)){reset('unknown');setError(copy.lostAccept)}
   else{setExisting(null);setError(errorMessage(copy,err))}
  })
 }
 // The existing-account decision belongs to a verified browser session, not the ambient cookie forever.
 // On return from another tab/window, require explicit fresh login. If a write was pending, never blindly repeat it.
 const hasExisting=!!existing,privateBusy=action.busy,cancelAction=action.cancel
 useEffect(()=>{
  if(!hasExisting)return
  function retire(){
   cancelAction();setExisting(null);setLogin('');setPassword('');setCode('');setAlias('')
   if(privateBusy){setBranch('unknown');setError(copy.lostAccept)}
   else setError(copy.changed)
  }
  const visibility=()=>{if(document.visibilityState==='hidden')retire()}
  const show=(e:PageTransitionEvent)=>{if(e.persisted)retire()}
  window.addEventListener('focus',retire);document.addEventListener('visibilitychange',visibility);window.addEventListener('pageshow',show);window.addEventListener('pagehide',retire)
  return()=>{window.removeEventListener('focus',retire);document.removeEventListener('visibilitychange',visibility);window.removeEventListener('pageshow',show);window.removeEventListener('pagehide',retire)}
 },[hasExisting,privateBusy,cancelAction,copy])
 const codeField=<label className="client-onboarding-field">{copy.invitationCode}<input autoComplete="off" spellCheck={false} required maxLength={12} value={code} disabled={action.busy||!!prepared} onChange={e=>setCode(e.target.value.toUpperCase())}/></label>
 const aliasField=<label className="client-onboarding-field">{copy.pseudonym}<input autoComplete="off" required maxLength={60} value={alias} onChange={e=>setAlias(e.target.value)} disabled={action.busy}/><span className="client-onboarding-muted">{copy.aliasHint}</span></label>
 const passwordField=<label className="client-onboarding-field">{copy.password}<input type="password" autoComplete={branch==='new'?'new-password':'current-password'} required minLength={15} maxLength={128} value={password} onChange={e=>setPassword(e.target.value)} disabled={action.busy}/><span className="client-onboarding-muted">{copy.passwordHint}</span></label>
 if(preview!=='available')return <p role="status" className="client-onboarding-status">{preview==='loading'?copy.loading:copy.unavailable}</p>
 return <>
  {error&&<p role="alert" className="client-onboarding-error">{error}</p>}
  {branch==='choice'&&<><h2>{copy.choose}</h2><div className="client-onboarding-actions"><button className="button button-gold" type="button" onClick={()=>reset('new')}>{copy.newAccount}</button><button className="button button-outline" type="button" onClick={()=>reset('existing')}>{copy.existing}</button></div></>}
  {branch==='new'&&<>
   <p className="client-onboarding-muted">{copy.replaceWarning}</p>
   {!prepared?<form className="client-onboarding-form" onSubmit={prepare}>{codeField}{expired&&<p role="status">{copy.setupExpired}</p>}<button className="button button-gold" type="submit" disabled={action.busy}>{action.busy?copy.working:copy.prepare}</button></form>:
    <form className="client-onboarding-form" onSubmit={submitNew}>
     <section className="client-onboarding-secret"><StepHeading>{copy.generated}</StepHeading><p>{copy.generatedNotice}</p>
      <SecretValue label={copy.login} value={prepared.login} copy={copy} disabled={action.busy}/>
      <SecretValue label={copy.recoveryCode} value={prepared.recoveryCode} copy={copy} disabled={action.busy}/>
      <label className="client-onboarding-check"><input type="checkbox" checked={saved} disabled={action.busy} onChange={e=>setSaved(e.target.checked)}/>{copy.saved}</label>
     </section>
     {aliasField}{passwordField}
     <button className="button button-gold" type="submit" disabled={!saved||action.busy}>{action.busy?copy.working:copy.accept}</button>
     <button className="button button-outline" type="button" disabled={action.busy} onClick={()=>{setPrepared(null);setSaved(false);setPassword('');setExpired(false);setError(copy.generatedNotice)}}>{copy.reprepare}</button>
    </form>}
  </>}
  {branch==='existing'&&(!existing?<form className="client-onboarding-form" onSubmit={signIn}>
   <h2>{copy.loginTitle}</h2><label className="client-onboarding-field">{copy.login}<input required autoComplete="username" value={login} disabled={action.busy} onChange={e=>setLogin(e.target.value.toUpperCase())}/></label>
   {passwordField}<button className="button button-gold" type="submit" disabled={action.busy}>{action.busy?copy.working:copy.signIn}</button>
  </form>:<form className="client-onboarding-form" onSubmit={submitExisting}>
   <StepHeading>{copy.loggedAs}</StepHeading><p className="client-onboarding-status"><strong>{existing.client.login}</strong></p>{codeField}{aliasField}
   <button className="button button-gold" type="submit" disabled={action.busy}>{action.busy?copy.working:copy.confirmAccount}</button>
   <button className="button button-outline" type="button" disabled={action.busy} onClick={()=>reset('existing')}>{copy.changeAccount}</button>
  </form>)}
  {branch==='unknown'&&<Link className="button button-gold" to={path('/client/login',language)} replace>{copy.signIn}</Link>}
  {branch!=='choice'&&branch!=='unknown'&&<div className="client-onboarding-actions"><button className="button button-outline" type="button" disabled={action.busy} onClick={()=>reset('choice')}>{copy.back}</button></div>}
 </>
}
