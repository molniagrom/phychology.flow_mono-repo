import {useId,useLayoutEffect,useRef,useState} from 'react'
import type {IssuedCard} from '@/entities/client-card'
import type {ClientCardsCopy} from '../model/clientCardsCopy'

export function InvitationSecret({issued,copy,ready,stillAllowed,close}:{
 issued:IssuedCard;copy:ClientCardsCopy;ready:boolean;stillAllowed:()=>boolean;close:()=>void
}){
 const id=useId()
 const [showLink,setShowLink]=useState(false),[showCode,setShowCode]=useState(false)
 const [status,setStatus]=useState('')
 const linkRef=useRef<HTMLInputElement|null>(null),codeRef=useRef<HTMLInputElement|null>(null)
 useLayoutEffect(()=>{if(showLink){linkRef.current?.focus();linkRef.current?.select()}},[showLink])
 useLayoutEffect(()=>{if(showCode){codeRef.current?.focus();codeRef.current?.select()}},[showCode])
 async function copyValue(kind:'link'|'code'){
  if(!ready||!stillAllowed())return
  const value=issued.credentials[kind]
  try{await navigator.clipboard.writeText(value);if(stillAllowed())setStatus(kind==='link'?copy.copiedLink:copy.copiedCode)}
  catch{
   if(!stillAllowed())return
   if(kind==='link')setShowLink(true);else setShowCode(true)
   setStatus((kind==='link'?copy.link:copy.code)+': '+copy.copyFallback)
  }
 }
 return <section className="client-cards-secret" aria-labelledby={id+'-heading'}>
  <div className="client-cards-card-heading"><h2 id={id+'-heading'}>{copy.pairTitle} · {copy.invitation}{issued.card.number}</h2><button type="button" className="button button-outline" onClick={close}>{copy.close}</button></div>
  <p className="client-cards-muted">{copy.pairNotice}</p><p className="client-cards-warning">{copy.warning}</p>
  <div className="client-cards-secret-panel">
   <h3>{copy.link}</h3>
   <button type="button" className="button button-outline" disabled={!ready} onClick={()=>void copyValue('link')}>{copy.copyLink}</button>
   {showLink&&<input ref={linkRef} className="client-cards-secret-value" aria-label={copy.link} readOnly value={issued.credentials.link} onFocus={e=>e.currentTarget.select()}/>}
  </div>
  <div className="client-cards-secret-panel">
   <h3>{copy.code}</h3><p>{copy.separate}</p>
   <button type="button" className="button button-outline" disabled={!ready} aria-expanded={showCode} onClick={()=>{if(stillAllowed()){setShowCode(!showCode);setStatus('')}}}>{showCode?copy.hideCode:copy.showCode}</button>
   {showCode&&<><input ref={codeRef} className="client-cards-secret-value" aria-label={copy.code} readOnly value={issued.credentials.code} onFocus={e=>e.currentTarget.select()}/><button type="button" className="button button-outline" disabled={!ready} onClick={()=>void copyValue('code')}>{copy.copyCode}</button></>}
  </div>
  {status&&<p role="status" className="client-cards-status">{status}</p>}
 </section>
}
