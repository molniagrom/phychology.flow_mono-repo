import {useEffect, useRef} from 'react'
import {Icon} from '@/shared/ui'
import type {Language} from '@/shared/i18n'
import {lockCopy} from '../model/copy'
import './lockedSessionView.css'

type ConfirmationProps={
 language:Language
 onCancel:()=>void
 onConfirm:()=>void
}

export function ManualLockConfirmation({language,onCancel,onConfirm}:ConfirmationProps){
 const copy=lockCopy[language]
 const dialog=useRef<HTMLDialogElement>(null)
 const cancel=useRef<HTMLButtonElement>(null)
 useEffect(()=>{
  const element=dialog.current
  const opener=document.activeElement
  if(element&&!element.open) element.showModal()
  cancel.current?.focus()
  return ()=>{
   if(element?.open) element.close()
   if(opener instanceof HTMLElement&&opener.isConnected) opener.focus()
  }
 },[])
 return <dialog ref={dialog} className="manual-lock-confirmation" aria-labelledby="manual-lock-title" aria-describedby="manual-lock-warning" onCancel={event=>{event.preventDefault();onCancel()}}>
  <h2 id="manual-lock-title">{copy.manualTitle}</h2>
  <p id="manual-lock-warning">{copy.manualWarning}</p>
  <div className="locked-session-actions">
   <button ref={cancel} type="button" className="button button-outline" onClick={onCancel}>{copy.cancel}</button>
   <button type="button" className="button button-gold" onClick={onConfirm}>{copy.discardAndLock}</button>
  </div>
 </dialog>
}

type LockedSessionProps={
 language:Language
 state:'checking'|'locked'|'error'|'uncertain'|'unlocking'|'signingOut'
 error:'credentials'|'challenge'|'rate'|'network'|null
 canUnlock:boolean
 onUnlock:(password:string)=>void
 onRetry:()=>void
 onSignOut:()=>void
 onLoginFallback:()=>void
}

export function LockedSessionView({language,state,error,canUnlock,onUnlock,onRetry,onSignOut,onLoginFallback}:LockedSessionProps){
 const copy=lockCopy[language]
 const heading=useRef<HTMLHeadingElement>(null)
 const password=useRef<HTMLInputElement>(null)
 const busy=state==='checking'||state==='unlocking'||state==='signingOut'
 const showPassword=canUnlock&&state==='locked'
 useEffect(()=>{heading.current?.focus()},[])
 useEffect(()=>{
  const clear=()=>{if(password.current) password.current.value=''}
  const hide=()=>{if(document.visibilityState==='hidden') clear()}
  window.addEventListener('blur',clear)
  window.addEventListener('pagehide',clear)
  document.addEventListener('visibilitychange',hide)
  return ()=>{
   clear()
   window.removeEventListener('blur',clear)
   window.removeEventListener('pagehide',clear)
   document.removeEventListener('visibilitychange',hide)
  }
 },[])
 const description=state==='locked'?(canUnlock?copy.lockedNote:copy.lockedCannotUnlock):state==='checking'?copy.checking:state==='unlocking'?copy.unlocking:state==='signingOut'?copy.signingOut:state==='uncertain'?copy.uncertainNote:copy.errorNote
 const errorText=error==='credentials'?copy.wrongPassword:error==='challenge'?copy.challengeExpired:error==='rate'?copy.rateLimited:error==='network'?copy.networkError:null
 return <main className="locked-session">
  <section className="locked-session-card" aria-labelledby="locked-session-title" aria-busy={busy}>
   <div className="locked-session-heading">
    <span className="locked-session-mark" aria-hidden="true"><Icon name="shield"/></span>
    <h1 id="locked-session-title" ref={heading} tabIndex={-1}>{state==='locked'?copy.lockedTitle:copy.hiddenTitle}</h1>
    <p className="locked-session-copy" role="status">{description}</p>
   </div>
   {errorText&&<p id="locked-session-error" className="locked-session-error" role="alert">{errorText}</p>}
   {showPassword&&<form className="locked-session-form" onSubmit={event=>{
    event.preventDefault()
    const input=password.current
    if(!input||!input.value||busy)return
    const value=input.value
    input.value=''
    onUnlock(value)
   }}>
    <label className="locked-session-field">
     <span>{copy.password}</span>
     <input ref={password} type="password" autoComplete="current-password" required maxLength={128} aria-invalid={error==='credentials'||undefined} aria-describedby={errorText?'locked-session-error':undefined}/>
    </label>
    <button className="button button-gold" type="submit">{copy.unlock}</button>
   </form>}
   <div className="locked-session-actions">
    {!busy&&error!=='challenge'&&(!showPassword||error==='rate')&&<button type="button" className="button button-outline" onClick={onRetry}>{copy.retry}</button>}
    <button type="button" className="button button-outline" disabled={busy} onClick={onLoginFallback}>{copy.fullLogin}</button>
    <button type="button" className="button button-outline" disabled={busy} onClick={onSignOut}>{copy.signOut}</button>
   </div>
  </section>
 </main>
}
