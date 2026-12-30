import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
import { translations, type Language } from '@/shared/i18n'
import { dashboardCopy } from '../model/dashboardCopy'
import { Icon, ThemeToggle, type IconName } from '@/shared/ui'
import '../styles/Dashboard.css'
import '../styles/DashboardWorkspace.css'
import { useTherapy } from '../model/useTherapy'
import type { Editor } from './mobile/Editor'
import type { Task } from '../model/types'
import { mobileCopy } from '../model/mobileCopy'
import { DashboardEditor } from './DashboardEditor'
import { DashboardClients, DashboardTasks, DashboardAnalytics } from './DashboardWorkspace'
import { dashboardTabs, type DashboardTab } from '../model/dashboardNavigation'
const ClientCardsWorkspace = lazy(() => import('@/features/manage-client-cards/ui/ClientCardsWorkspace').then(m => ({ default: m.ClientCardsWorkspace })))
const TemplateWorkspace = lazy(() => import('@/features/manage-test-templates').then(m => ({ default: m.TemplateWorkspace })))
const ProtocolWorkspace = lazy(() => import('@/features/manage-protocols').then(m => ({ default: m.ProtocolWorkspace })))

const navIcons: Record<DashboardTab, IconName> = { home: 'home', clients: 'users', tasks: 'squareCheck', analytics: 'chart', protocols: 'list', tests: 'layers' }
const quickIcons: IconName[] = ['plus', 'layers', 'calendar', 'chart']
const metrics = [
  { icon: 'users', value: '12', delta: '+2', color: 'gold' },
  { icon: 'squareCheck', value: '34', delta: '+6', color: 'blue' },
  { icon: 'chart', value: '78%', color: 'blue' },
  { icon: 'calendar', value: '5', color: 'gold' },
] as const
type DashboardProps = {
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
  return props.tab === 'protocols' || props.tab === 'tests' || props.tab === 'clients' ? <DashboardLayout {...props} /> : <DemoDashboard {...props} />
}

function DemoDashboard(props: DashboardProps) {
  const therapy = useTherapy()
  return <DashboardLayout {...props} therapy={therapy} />
}

function DashboardLayout({ language, brand, mark, tab, dashboardTabLink, userName, actorId, sessionVerified, onSignOut, signOutPending, signOutError, therapy }: DashboardProps & { therapy?: ReturnType<typeof useTherapy> }) {
  const copy = dashboardCopy[language]
  const { close, navigation } = translations[language]
  const [query, setQuery] = useState('')
  const data = therapy?.data
  const navLabels: Record<DashboardTab, string> = { home: copy.home, clients: copy.clients, tasks: copy.assignments, analytics: copy.analytics, protocols: copy.protocols, tests: copy.tests }
  const [editor, setEditor] = useState<Editor | null>(null)
  const [saved, setSaved] = useState('')
  const more = mobileCopy[language]
  const routerNavigate = useNavigate()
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

  const navigate = (next: DashboardTab) => routerNavigate(dashboardTabLink(next))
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
          <button className="dashboard-nav-item" type="button" onClick={() => showNotice(copy.settings)}><Icon name="settings" />{copy.settings}</button>
        </nav>
        <section className="dashboard-upgrade" aria-labelledby="dashboard-pro">
          <h2 id="dashboard-pro"><Icon name="crown" />Pro</h2>
          <p>{copy.proBody}</p>
          <button className="button button-gold" type="button" onClick={() => showNotice(copy.upgrade)}>{copy.upgrade}<Icon name="arrow" /></button>
        </section>
      </aside>

      <header className="dashboard-topbar">
        {therapy ? <div className="dashboard-search" role="search">
          <Icon name="search" />
          <input ref={search} type="search" aria-label={copy.search} placeholder={copy.search} value={query} onChange={event => setQuery(event.currentTarget.value)} />
          <kbd>Ctrl + K</kbd>
        </div> : <span>{tab==='clients'?copy.clients:tab==='tests'?copy.tests:copy.protocols}</span>}
        <div className="dashboard-user">
          <ThemeToggle copy={translations[language]} />
          <button className="icon-button dashboard-bell" type="button" aria-label={copy.notifications} onClick={() => showNotice(copy.notifications)}><Icon name="bell" /></button>
          <details className="dashboard-profile">
            <summary aria-label={userName}>
              <img src={`${import.meta.env.BASE_URL}demo-profile.png`} width="58" height="58" alt="" />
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
        {tab === 'home' && <>

        <div className="dashboard-welcome">
          <div><h1>{translations[language].authGreeting} {userName}</h1><p>{copy.summary}</p></div>
          <button className="button button-gold" type="button" onClick={() => navigate('clients')}><Icon name="plus" />{copy.addClient}</button>
        </div>

        <ul className="dashboard-metrics">
          {metrics.map((metric, index) => (
            <li className="dashboard-card dashboard-metric" key={metric.icon}>
              <span className={`dashboard-tile ${metric.color}`}><Icon name={metric.icon} /></span>
              <span><strong>{index === 0 && data ? data.clients.length : index === 1 && data ? data.tasks.filter(task => !task.completed).length : metric.value}</strong><span className="dashboard-metric-label">{copy.metrics[index]}{metric.icon === 'chart' && <span title={copy.progressInfo}><Icon name="info" /></span>}</span></span>
              {'delta' in metric && <span className="dashboard-delta"><Icon name="up" />{metric.delta}</span>}
            </li>
          ))}
        </ul>

        <div className="dashboard-lists">
          <section className="dashboard-card dashboard-list-card" aria-labelledby="dashboard-clients">
            <div className="dashboard-card-heading">
              <h2 id="dashboard-clients">{copy.myClients} ({data?.clients.length ?? 0})</h2>
              <button className="text-button" type="button" onClick={() => navigate('clients')}>{copy.allClients}<Icon name="arrow" /></button>
            </div>
            {listProps && <DashboardClients {...listProps} data={{ ...listProps.data, clients: listProps.data.clients.slice(0, 4) }} />}

          </section>

          <section className="dashboard-card dashboard-list-card" aria-labelledby="dashboard-tasks">
            <div className="dashboard-card-heading">
              <h2 id="dashboard-tasks">{copy.todayAssignments} <span className="dashboard-task-count">{data?.tasks.filter(task => task.day === 'today').length ?? 0}</span></h2>
              <button className="text-button" type="button" onClick={() => navigate('tasks')}>{copy.allAssignments}<Icon name="arrow" /></button>
            </div>
            {taskProps && <DashboardTasks {...taskProps} day="today" />}

          </section>
        </div>

        <div className="dashboard-bottom">
          <section className="dashboard-card dashboard-quick" aria-labelledby="dashboard-quick">
            <h2 id="dashboard-quick">{copy.quickActions}</h2>
            <div className="dashboard-quick-grid">
              {copy.actions.map((action, index) => <button key={action} className={`dashboard-tile ${index === 0 ? 'gold' : 'blue'}`} type="button" disabled={index === 1 || !data} onClick={() => index === 0 ? openEditor({ kind: 'task' }) : index === 3 ? navigate('analytics') : showNotice(action)}><Icon name={quickIcons[index]} /><span>{action}</span></button>)}
            </div>
          </section>
          <section className="dashboard-promo" aria-labelledby="dashboard-promo">
            <img src={mark} alt="" />
            <div><h2 id="dashboard-promo">{copy.promoTitle}</h2><p>{copy.promoBody}</p></div>
          </section>
        </div>
        </>}
        {(tab === 'tasks' || tab === 'analytics') && <div className="dashboard-welcome"><div><h1>{tab === 'tasks' ? copy.assignments : copy.analytics}</h1><p>{tab === 'analytics' ? more.period : copy.summary}</p></div>{tab === 'tasks' && <button className="button button-gold" disabled={!data} onClick={() => openEditor({ kind: 'task' })}><Icon name="plus" />{more.newTask}</button>}</div>}
        {tab === 'tasks' && taskProps && <>{(['today', 'tomorrow'] as const).map(day => <section className="dashboard-card dashboard-list-card" key={day}><h2>{day === 'today' ? more.today : more.tomorrow}</h2><DashboardTasks {...taskProps} day={day}/></section>)}</>}
        {tab === 'analytics' && data && <DashboardAnalytics data={data} language={language} />}
      </main>
      <nav className="dashboard-bottom-nav" aria-label={navigation}>{dashboardTabs.map(item => <Link key={item} to={dashboardTabLink(item)} aria-current={tab === item ? 'page' : undefined}><Icon name={navIcons[item]}/><span>{item === 'protocols' ? copy.protocolsMobile : navLabels[item]}</span></Link>)}</nav>
      {editor && therapy && <DashboardEditor editor={editor} close={() => setEditor(null)} therapy={therapy} language={language} success={setSaved} />}


      <dialog className="site-dialog" ref={dialog} aria-labelledby="dashboard-dialog-title">
        <button className="icon-button dialog-close" type="button" onClick={() => dialog.current?.close()} aria-label={close}><Icon name="close" /></button>
        <h2 id="dashboard-dialog-title">{notice}</h2>
        <p>{copy.demoNotice}</p>
      </dialog>
    </div>
  )
}


