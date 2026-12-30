import {useEffect,useState} from 'react'
import {useLocation,useNavigate} from 'react-router'
import {checkInvitePreview,INVITE_TOKEN,type PreviewState} from '@/entities/client-card'
import type {Language} from '@/shared/i18n'
import {clientCardsCopy} from '../model/clientCardsCopy'
import '../clientCards.css'

function readToken(hash:string){const raw=hash.slice(1);return INVITE_TOKEN.test(raw)?raw:null}
export function ClientInvitePreview({language}:{language:Language}){
 const location=useLocation(),navigate=useNavigate(),copy=clientCardsCopy[language]
 const [seenHash,setSeenHash]=useState(location.hash)
 const [token,setToken]=useState(()=>readToken(location.hash))
 const [result,setResult]=useState<{token:string;state:PreviewState}|null>(null)
 if(location.hash!==seenHash){setSeenHash(location.hash);if(location.hash)setToken(readToken(location.hash))}
 useEffect(()=>{
  // Replace rather than push; do not pass the secret through router state or a query key.
  if(location.hash)navigate({pathname:'/invite',search:location.search,hash:''},{replace:true})
 },[location.hash,location.search,navigate])
 useEffect(()=>{
  if(!token)return
  const controller=new AbortController()
  void checkInvitePreview(token,controller.signal).then(state=>{if(!controller.signal.aborted)setResult({token,state})})
  return()=>controller.abort()
 },[token])
 const status=token?(result?.token===token?result.state:'loading'):'unavailable'
 return <main className="client-cards-invite-preview">
  <section className="client-cards-panel">
   <div className="client-cards-heading"><h1>{copy.previewTitle}</h1></div>
   <p role="status" className="client-cards-status">{status==='loading'?copy.previewLoading:status==='available'?copy.previewAvailable:copy.previewUnavailable}</p>
   <p className="client-cards-muted">{copy.previewNotice}</p><p className="client-cards-warning">{copy.warning}</p>
  </section>
 </main>
}
