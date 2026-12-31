import { useEffect,useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Navigate } from 'react-router'
import { sessionOptions } from '@/entities/session'
import { Dashboard } from '@/widgets/demo-dashboard'
import { Brand } from '@/widgets/site-shell'
import { type Site } from '@/shared/config'
import type { Language } from '@/shared/i18n'
import { dashboardTabPath, type DashboardTab } from '@/widgets/demo-dashboard/model/dashboardNavigation'
import {usePsychologistLock} from '@/features/psychologist-settings/model/usePsychologistLock'
import {LockedSessionView,ManualLockConfirmation} from '@/features/psychologist-settings/ui/LockedSessionView'

type Props={site:Site;language:Language;tab:DashboardTab}
type ReadyProps=Props&{actorId:string;retiring:boolean;lock:ReturnType<typeof usePsychologistLock>}
function ReadyWorkspace({site,language,tab,actorId,retiring,lock}:ReadyProps){
 const [confirm,setConfirm]=useState(false)
 const concealed=retiring||lock.concealing
 return <>
  {concealed&&<main className="auth-main"><p className="loading-status" role="status">{site.copy.authChecking}</p></main>}
  <div hidden={concealed} inert={concealed}><Dashboard key={actorId+':'+tab} tab={tab} language={language} brand={<Brand to={site.link('/')} />} dashboardTabLink={item=>site.link(dashboardTabPath(item))} actorId={actorId} sessionVerified={!retiring} onSignOut={lock.signOut} signOutPending={false} signOutError={false} onRequestLock={()=>setConfirm(true)} onAccessChanged={lock.actorChanged} onStatusChanged={lock.refresh}/></div>
  {confirm&&!concealed&&<ManualLockConfirmation language={language} onCancel={()=>setConfirm(false)} onConfirm={()=>{setConfirm(false);void lock.lock()}}/>}
 </>
}
export function ProtectedWorkspace({site,language,tab}:Props) {
 const lock=usePsychologistLock()
 const {gate,actorChanged}=lock
 const actorId=gate.kind==='ready'?gate.actorId:null
 // Existing query key remains the authoritative actor guard for mounted private features.
 const session=useQuery({...sessionOptions,enabled:actorId!==null,staleTime:Infinity,refetchOnWindowFocus:false,refetchOnMount:false})
 const ready=actorId!==null&&session.isSuccess&&session.data?.id===actorId
 useEffect(()=>{
  if(actorId!==null&&(session.isError||session.isSuccess&&session.data?.id!==actorId))queueMicrotask(actorChanged)
 },[actorId,session.isError,session.isSuccess,session.data?.id,actorChanged])
 if(gate.kind==='login')return <Navigate to={site.link('/login')} replace/>
 if(gate.kind!=='ready')return <LockedSessionView language={language} state={gate.kind} error={gate.error} canUnlock={gate.canUnlock} onUnlock={lock.unlock} onRetry={lock.retry} onSignOut={lock.signOut} onLoginFallback={lock.signOut}/>
 if(!ready)return <main className="auth-main"><p className="loading-status" role="status">{site.copy.authChecking}</p></main>
 return <ReadyWorkspace key={gate.actorId+':'+tab} actorId={gate.actorId} site={site} language={language} tab={tab} retiring={session.isFetching} lock={lock}/>
}
