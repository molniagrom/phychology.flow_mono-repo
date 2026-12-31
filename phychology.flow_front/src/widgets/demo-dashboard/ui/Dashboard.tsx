import {lazy,Suspense,type ReactNode} from 'react'
import {Link} from 'react-router'
import {translations,type Language} from '@/shared/i18n'
import {Icon,ThemeToggle,type IconName} from '@/shared/ui'
import {dashboardTabs,dashboardPrimaryTabs,type DashboardTab} from '../model/dashboardNavigation'
import {dashboardShellCopy} from '../model/shellCopy'
import '../styles/Dashboard.css'
import '../styles/DashboardWorkspace.css'
import '@/features/psychologist-home/ui/psychologistHome.css'

const PsychologistHome=lazy(()=>import('@/features/psychologist-home/ui/PsychologistHome').then(m=>({default:m.PsychologistHome})))
const ClientCardsWorkspace=lazy(()=>import('@/features/manage-client-cards/ui/ClientCardsWorkspace').then(m=>({default:m.ClientCardsWorkspace})))
const TemplateWorkspace=lazy(()=>import('@/features/manage-test-templates').then(m=>({default:m.TemplateWorkspace})))
const ProtocolWorkspace=lazy(()=>import('@/features/manage-protocols').then(m=>({default:m.ProtocolWorkspace})))
const DashboardAssignments=lazy(()=>import('@/features/dashboard-operations/ui/DashboardAssignments').then(m=>({default:m.DashboardAssignments})))
const SettingsWorkspace=lazy(()=>import('@/features/psychologist-settings/ui/SettingsWorkspace').then(m=>({default:m.SettingsWorkspace})))
const DashboardAnalytics=lazy(()=>import('@/features/dashboard-operations/ui/DashboardAnalytics').then(m=>({default:m.DashboardAnalytics})))

const navIcons:Record<DashboardTab,IconName>={home:'home',clients:'users',tasks:'squareCheck',analytics:'chart',protocols:'list',tests:'layers',settings:'settings'}
export type DashboardProps={
 language:Language;brand:ReactNode;tab:DashboardTab;dashboardTabLink:(tab:DashboardTab)=>string;actorId:string;
 sessionVerified:boolean;onSignOut:()=>void;signOutPending:boolean;signOutError:boolean;onRequestLock:()=>void;onAccessChanged:()=>void;onStatusChanged:()=>void
}
export function Dashboard({language,brand,tab,dashboardTabLink,actorId,sessionVerified,onSignOut,signOutPending,signOutError,onRequestLock,onAccessChanged,onStatusChanged}:DashboardProps){
 const copy=dashboardShellCopy[language],navLabels:Record<DashboardTab,string>=copy
 const loading=<p role="status">{copy.loading}</p>
 return <div className="dashboard">
  <aside className="dashboard-sidebar" id="dashboard-sidebar">
   {brand}
   <nav aria-label={translations[language].navigation}>{dashboardTabs.map(item=><Link className="dashboard-nav-item" key={item} to={dashboardTabLink(item)} aria-current={tab===item?'page':undefined}><Icon name={navIcons[item]}/>{navLabels[item]}</Link>)}</nav>
  </aside>
  <header className="dashboard-topbar">
   <span>{navLabels[tab]}</span>
   <div className="dashboard-user">
    <ThemeToggle copy={translations[language]}/>
    <details className="dashboard-profile">
     <summary aria-label={copy.specialist}>
      <span className="dashboard-real-avatar" aria-hidden="true"><Icon name="user"/></span>
      <span className="dashboard-profile-name"><b>{copy.specialist}</b></span>
      <span className="dashboard-profile-chevron"><Icon name="chevron"/></span>
     </summary>
     <div className="dashboard-profile-menu"><Link className="dashboard-profile-settings" to={dashboardTabLink('settings')} aria-current={tab==='settings'?'page':undefined} onClick={event=>{const menu=event.currentTarget.closest('details');if(menu)menu.open=false}}><Icon name="settings"/>{copy.settings}</Link><button className="dashboard-sign-out" type="button" disabled={!sessionVerified} onClick={()=>{onRequestLock()}}><Icon name="lock"/>{copy.lock}</button><button className="dashboard-sign-out" type="button" disabled={signOutPending} onClick={onSignOut}>{signOutPending?translations[language].authSigningOut:copy.signOut}</button>
     {signOutError&&<p role="alert">{translations[language].authLogoutError}</p>}</div>
    </details>
   </div>
  </header>
  <main className="dashboard-main">
   {tab==='clients'&&<Suspense fallback={loading}><ClientCardsWorkspace actorId={actorId} language={language} verified={sessionVerified} retiring={signOutPending}/></Suspense>}
   {tab==='tests'&&<Suspense fallback={loading}><TemplateWorkspace actor={{role:'PSYCHOLOGIST',id:actorId}} language={language} verified={sessionVerified}/></Suspense>}
   {tab==='protocols'&&<Suspense fallback={loading}><ProtocolWorkspace actorId={actorId} language={language} verified={sessionVerified}/></Suspense>}
   {tab==='home'&&(sessionVerified?<Suspense fallback={loading}><PsychologistHome actorId={actorId} verified={sessionVerified} language={language} links={{clients:dashboardTabLink('clients'),tests:dashboardTabLink('tests'),protocols:dashboardTabLink('protocols')}}/></Suspense>:loading)}
   {tab==='tasks'&&(sessionVerified?<Suspense fallback={loading}><DashboardAssignments actorId={actorId} verified={sessionVerified} language={language} clientsLink={dashboardTabLink('clients')}/></Suspense>:loading)}
   {tab==='settings'&&(sessionVerified?<Suspense fallback={loading}><SettingsWorkspace actorId={actorId} language={language} onSignOut={onSignOut} signOutPending={signOutPending} signOutError={signOutError} onRequestLock={onRequestLock} onAccessChanged={onAccessChanged} onStatusChanged={onStatusChanged}/></Suspense>:loading)}
   {tab==='analytics'&&(sessionVerified?<Suspense fallback={loading}><DashboardAnalytics actorId={actorId} verified={sessionVerified} language={language} assignmentsLink={dashboardTabLink('tasks')}/></Suspense>:loading)}
  </main>
  <nav className="dashboard-bottom-nav" aria-label={translations[language].navigation}>{dashboardPrimaryTabs.map(item=><Link key={item} to={dashboardTabLink(item)} aria-current={tab===item?'page':undefined}><Icon name={navIcons[item]}/><span>{item==='protocols'?copy.protocolsMobile:navLabels[item]}</span></Link>)}</nav>
 </div>
}