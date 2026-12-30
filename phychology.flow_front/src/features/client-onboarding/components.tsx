import {useId,useLayoutEffect,useRef,useState,type ReactNode} from 'react'
import type {ClientCopy} from './copy'

export function ClientPanel({title,copy,children}:{title:string;copy:ClientCopy;children:ReactNode}){
 return <main className="client-onboarding"><section className="client-onboarding-panel"><div className="client-onboarding-heading"><h1 tabIndex={-1}>{title}</h1></div><p className="client-onboarding-warning">{copy.warning}</p>{children}</section></main>
}
export function SecretValue({label,value,copy,disabled=false}:{label:string;value:string;copy:ClientCopy;disabled?:boolean}){
 const id=useId(),input=useRef<HTMLInputElement>(null),toggle=useRef<HTMLButtonElement>(null)
 const [show,setShow]=useState(false),[message,setMessage]=useState('')
 useLayoutEffect(()=>{if(show){input.current?.focus();input.current?.select()}},[show])
 async function copySecret(){
  try{await navigator.clipboard.writeText(value);setMessage(label+': '+copy.copied)}
  catch{setShow(true);setMessage(label+': '+copy.fallback)}
 }
 return <div className="client-onboarding-secret-row"><p id={id}>{label}</p><div className="client-onboarding-actions">
  <button ref={toggle} type="button" className="button button-outline" aria-expanded={show} disabled={disabled} onClick={()=>{setShow(!show);setMessage('');if(show)toggle.current?.focus()}}>{show?copy.hide:copy.reveal} {label}</button>
  <button type="button" className="button button-outline" disabled={disabled} onClick={()=>void copySecret()}>{copy.copy} {label}</button>
 </div>{show&&<input ref={input} readOnly aria-labelledby={id} value={value} autoComplete="off" spellCheck={false} onFocus={e=>e.currentTarget.select()}/>}
 {message&&<p role="status" className="client-onboarding-status">{message}</p>}</div>
}
export function StepHeading({children}:{children:ReactNode}){const ref=useRef<HTMLHeadingElement>(null);useLayoutEffect(()=>{ref.current?.focus()},[]);return <h2 ref={ref} tabIndex={-1}>{children}</h2>}
export function RecoveryOnce({code,copy,finish}:{code:string;copy:ClientCopy;finish:()=>void}){
 const [saved,setSaved]=useState(false)
 return <section className="client-onboarding-secret"><StepHeading>{copy.recovered}</StepHeading><p>{copy.oneTime}</p>
  <SecretValue label={copy.recoveryCode} value={code} copy={copy}/>
  <label className="client-onboarding-check"><input type="checkbox" checked={saved} onChange={e=>setSaved(e.target.checked)}/>{copy.savedRecovery}</label>
  <button type="button" disabled={!saved} className="button button-gold" onClick={finish}>{copy.continueLogin}</button>
 </section>
}
