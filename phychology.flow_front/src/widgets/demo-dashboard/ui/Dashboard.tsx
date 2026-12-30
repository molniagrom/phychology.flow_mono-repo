import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { translations, type Language } from '@/shared/i18n'
import { dashboardCopy } from '../model/dashboardCopy'
import { Icon, ThemeToggle, type IconName } from '@/shared/ui'
import '../styles/Dashboard.css'
import '@/features/psychologist-home/ui/psychologistHome.css'
import '../styles/DashboardWorkspace.css'
import type { useTherapy } from '../model/useTherapy'
import type { Editor } from './mobile/Editor'
import type { Task } from '../model/types'
import { mobileCopy } from '../model/mobileCopy'
import { homeCopy } from '@/features/psychologist-home/model/copy'
import { dashboardTabs, type DashboardTab } from '../model/dashboardNavigation'
const DemoDashboard = lazy(() => import('./DemoDashboard').then(m => ({default:m.DemoDashboard})))
const DashboardEditor = lazy(() => import('./DashboardEditor').then(m => ({default:m.DashboardEditor})))
const DashboardTasks = lazy(() => import('./DashboardWorkspace').then(m => ({default:m.DashboardTasks})))
const DashboardAnalytics = lazy(() => import('./DashboardWorkspace').then(m => ({default:m.DashboardAnalytics})))
const PsychologistHome = lazy(() => import('@/features/psychologist-home/ui/PsychologistHome').then(m => ({ default: m.PsychologistHome })))
const ClientCardsWorkspace = lazy(() => import('@/features/manage-client-cards/ui/ClientCardsWorkspace').then(m => ({ default: m.ClientCardsWorkspace })))
const TemplateWorkspace = lazy(() => import('@/features/manage-test-templates').then(m => ({ default: m.TemplateWorkspace })))
const ProtocolWorkspace = lazy(() => import('@/features/manage-protocols').then(m => ({ default: m.ProtocolWorkspace })))

const navIcons: Record<DashboardTab, IconName> = { home: 'home', clients: 'users', tasks: 'squareCheck', analytics: 'chart', protocols: 'list', tests: 'layers' }
export type DashboardProps = {
  language: Language
  brand: ReactNode
  mark: string
  tab: DashboardTab
  dashboardTabLink: (tab: DashboardTab) => string
  userName: string
  actorId: string
  sessionVerified: boolean
  onSignOut: () => void
  signOutPending: boolean
  signOutError: boolean
}

export function Dashboard(props: DashboardProps) {
  return props.tab !== 'tasks' && props.tab !== 'analytics' ? <DashboardLayout {...props} /> : <Suspense fallback={<p role="status">{mobileCopy[props.language].loading}…</p>}><DemoDashboard {...props} /></Suspense>
}

export function DashboardLayout({ language, brand, tab, dashboardTabLink, userName, actorId, sessionVerified, onSignOut, signOutPending, signOutError, therapy }: DashboardProps & { therapy?: ReturnType<typeof useTherapy> }) {
  const copy = dashboardCopy[language]
  const { close, navigation } = translations[language]
  const [query, setQuery] = useState('')
  const data = therapy?.data
  const navLabels: Record<DashboardTab, string> = { home: copy.home, clients: copy.clients, tasks: copy.assignments+' · '+homeCopy[language].demo, analytics: copy.analytics+' · '+homeCopy[language].demo, protocols: copy.protocols, tests: copy.tests }
  const [editor, setEditor] = useState<Editor | null>(null)
  const [saved, setSaved] = useState('')
  const more = mobileCopy[language]

  const [notice, setNotice] = useState('')
  const search = useRef<HTMLInputElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    function focusSearch(event: KeyboardEvent) {
      if (search.current && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && !dialog.current?.open) {
        event.preventDefault()
        search.current?.focus()
      }
    }
    window.addEventListener('keydown', focusSearch)
    return () => window.removeEventListener('keydown', focusSearch)
  }, [])

  function showNotice(title: string) {
    setNotice(title)
    dialog.current?.showModal()
  }

  function openEditor(next: Editor) {
    setSaved('')
    setEditor(next)
  }

  const listProps = data ? { data, language, query, edit: openEditor } : null
  const taskProps = listProps && therapy ? { ...listProps, busy: therapy.busy, toggle: (task: Task) => { void therapy.mutate(() => therapy.service.toggleTask(task.id)) } } : null

  return (
    <div className="dashboard">
      <aside className="dashboard-sidebar" id="dashboard-sidebar">
        {brand}
        <nav aria-label={navigation}>
          {dashboardTabs.map(item => <Link className="dashboard-nav-item" key={item} to={dashboardTabLink(item)} aria-current={tab === item ? 'page' : undefined}><Icon name={navIcons[item]} />{navLabels[item]}</Link>)}
          {therapy&&<button className="dashboard-nav-item" type="button" onClick={() => showNotice(copy.settings)}><Icon name="settings" />{copy.settings}</button>}
        </nav>
        {therapy&&<section className="dashboard-upgrade" aria-labelledby="dashboard-pro">
          <h2 id="dashboard-pro"><Icon name="crown" />Pro</h2>
          <p>{copy.proBody}</p>
          <button className="button button-gold" type="button" onClick={() => showNotice(copy.upgrade)}>{copy.upgrade}<Icon name="arrow" /></button>
        </section>}
      </aside>

      <header className="dashboard-topbar">
        {therapy ? <div className="dashboard-search" role="search">
          <Icon name="search" />
          <input ref={search} type="search" aria-label={copy.search} placeholder={copy.search} value={query} onChange={event => setQuery(event.currentTarget.value)} />
          <kbd>Ctrl + K</kbd>
        </div> : <span>{tab==='home'?copy.home:tab==='clients'?copy.clients:tab==='tests'?copy.tests:copy.protocols}</span>}
        <div className="dashboard-user">
          <ThemeToggle copy={translations[language]} />
          {therapy&&<button className="icon-button dashboard-bell" type="button" aria-label={copy.notifications} onClick={() => showNotice(copy.notifications)}><Icon name="bell" /></button>}
          <details className="dashboard-profile">
            <summary aria-label={userName}>
              {therapy?<img src={`${import.meta.env.BASE_URL}demo-profile.png`} width="58" height="58" alt="" />:<span className="dashboard-real-avatar" aria-hidden="true"><Icon name="user"/></span>}
              <span className="dashboard-profile-name"><b>{userName}</b><span>{copy.specialist}</span></span>
              <span className="dashboard-profile-chevron"><Icon name="chevron" /></span>
            </summary>
            <button className="dashboard-sign-out" type="button" disabled={signOutPending} onClick={onSignOut}>{signOutPending ? translations[language].authSigningOut : copy.signOut}</button>
            {signOutError && <p role="alert">{translations[language].authLogoutError}</p>}
          </details>
        </div>
      </header>

      <main className="dashboard-main">
        {tab === 'clients' && <Suspense fallback={<p role="status">{more.loading}…</p>}><ClientCardsWorkspace actorId={actorId} language={language} verified={sessionVerified} retiring={signOutPending} /></Suspense>}
        {tab === 'tests' && <Suspense fallback={<p role="status">{more.loading}…</p>}><TemplateWorkspace actor={{role:'PSYCHOLOGIST',id:actorId}} language={language} verified={sessionVerified} /></Suspense>}
        {tab === 'protocols' && <Suspense fallback={<p role="status">{more.loading}…</p>}><ProtocolWorkspace actorId={actorId} language={language} verified={sessionVerified} /></Suspense>}
        {therapy && <p className="dashboard-feedback" role="status">{copy.demoDataNotice}</p>}
        {saved && <p className="save-confirmation" role="status">{saved}</p>}
        {therapy?.loading && <p className="loading-status" role="status">{more.loading}…</p>}
        {therapy?.error && !editor && <p role="alert">{more.error} <button className="text-button" onClick={() => void therapy.reload()}>{more.retry}</button></p>}
        {tab === 'home' && (sessionVerified?<Suspense fallback={<p role="status">{homeCopy[language].loading}</p>}><PsychologistHome actorId={actorId} verified={sessionVerified} language={language} userName={userName} links={{clients:dashboardTabLink('clients'),tests:dashboardTabLink('tests'),protocols:dashboardTabLink('protocols')}}/></Suspense>:<p role="status">{homeCopy[language].loading}</p>)}
        {(tab === 'tasks' || tab === 'analytics') && <div className="dashboard-welcome"><div><h1>{tab === 'tasks' ? copy.assignments : copy.analytics}</h1><p>{tab === 'analytics' ? more.period : copy.summary}</p></div>{tab === 'tasks' && <button className="button button-gold" disabled={!data} onClick={() => openEditor({ kind: 'task' })}><Icon name="plus" />{more.newTask}</button>}</div>}
        {tab === 'tasks' && taskProps && <Suspense fallback={<p role='status'>{more.loading}…</p>}>{(['today', 'tomorrow'] as const).map(day => <section className="dashboard-card dashboard-list-card" key={day}><h2>{day === 'today' ? more.today : more.tomorrow}</h2><DashboardTasks {...taskProps} day={day}/></section>)}</Suspense>}
        {tab === 'analytics' && data && <Suspense fallback={<p role='status'>{more.loading}…</p>}><DashboardAnalytics data={data} language={language}/></Suspense>}
      </main>
      <nav className="dashboard-bottom-nav" aria-label={navigation}>{dashboardTabs.map(item => <Link key={item} to={dashboardTabLink(item)} aria-current={tab === item ? 'page' : undefined}><Icon name={navIcons[item]}/><span>{item === 'protocols' ? copy.protocolsMobile : navLabels[item]}</span></Link>)}</nav>
      {editor && therapy && <Suspense fallback={<p role="status">{more.loading}…</p>}><DashboardEditor editor={editor} close={() => setEditor(null)} therapy={therapy} language={language} success={setSaved}/></Suspense>}

      {therapy&&<dialog className="site-dialog" ref={dialog} aria-labelledby="dashboard-dialog-title">
        <button className="icon-button dialog-close" type="button" onClick={() => dialog.current?.close()} aria-label={close}><Icon name="close" /></button>
        <h2 id="dashboard-dialog-title">{notice}</h2>
        <p>{copy.demoNotice}</p>
      </dialog>}
    </div>
  )
}
