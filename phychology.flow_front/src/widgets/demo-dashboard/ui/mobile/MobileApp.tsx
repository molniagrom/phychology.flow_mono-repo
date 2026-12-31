import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'
import type { Language } from '@/shared/i18n'
import { Icon, type IconName } from '@/shared/ui'
import { mobileCopy } from '../../model/mobileCopy'
import { ClientList, Gem, TaskList } from './components'
import { EditorForm, Modal, type Editor } from './Editor'
import { historicalMetrics, weeklyCompletion } from '../../model/mockService'
import { useTherapy } from '../../model/useTherapy'
import type { Task } from '../../model/types'
import { dashboardPrimaryTabs, dashboardTabPath } from '../../model/dashboardNavigation'
import '../../styles/mobile.css'
const tabs = dashboardPrimaryTabs.filter(tab => tab !== 'protocols' && tab !== 'tests')
const icons: IconName[] = ['home', 'users', 'squareCheck', 'chart']
export function MobileApp({ language }: { language: Language }) {
  const location = useLocation()
  const tab = tabs.find(item => location.pathname === dashboardTabPath(item)) ?? 'home'
  const tabLink = (item: typeof tab) => `${dashboardTabPath(item)}${location.search}`
  const copy = mobileCopy[language]
  const { data, loading, error, busy, reload, mutate, service } = useTherapy()
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState(false)
  const [editor, setEditor] = useState<Editor | null>(null)
  const [notice, setNotice] = useState('')
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { document.title = `TheraFlow — ${copy.nav[tabs.indexOf(tab)]}`; heading.current?.focus({ preventScroll: true }) }, [tab, copy])
  const openTask = (task: Task) => setEditor({ kind: 'task', task })
  async function save(input: { name: string; session: string; title: string; clientId: string; day: Task['day'] }) {
    if (!editor) return
    const ok = await mutate(() => editor.kind === 'client' ? service.saveClient({ id: editor.client?.id, name: input.name, session: input.session }) : service.saveTask({ id: editor.kind === 'task' ? editor.task?.id : undefined, title: input.title, clientId: input.clientId, day: input.day, completed: editor.kind === 'task' ? editor.task?.completed ?? false : false, icon: editor.kind === 'task' ? editor.task?.icon ?? 'sprout' : 'sprout' }))
    if (ok) { setEditor(null); setNotice(copy.saved) }
  }
  async function remove() {
    if (!editor) return
    const ok = await mutate(() => editor.kind === 'client' && editor.client ? service.removeClient(editor.client.id) : editor.kind === 'task' && editor.task ? service.removeTask(editor.task.id) : Promise.reject())
    if (ok) { setEditor(null); setNotice(copy.saved) }
  }
  const taskList = (day: Task['day'], checkboxes: boolean) => data && <TaskList tasks={data.tasks.filter(t => t.day === day)} clients={data.clients} copy={copy} checkboxes={checkboxes} busy={busy} edit={openTask} toggle={t => { void mutate(() => service.toggleTask(t.id)).then(ok => { if (ok) setNotice(copy.saved) }) }} />
  const filtered = data?.clients.filter(c => c.name.toLocaleLowerCase(language).includes(query.trim().toLocaleLowerCase(language))) ?? []
  return <div className="mobile-ui mobile-app">
    <header className="mobile-header"><Link className="mobile-brand" to={tabLink('home')}><Gem /><span>TheraFlow</span></Link><div className="mobile-header-actions">{tab === 'home' && <Link className="mobile-icon" to={tabLink('clients')} aria-label={copy.search}><Icon name="search" /></Link>}<button className="mobile-icon mobile-profile" aria-label={copy.profile} onClick={() => setEditor({ kind: 'profile' })}><Icon name="user" /></button></div></header>
    <main className="mobile-main">
      <div className="mobile-heading"><h1 ref={heading} tabIndex={-1}>{tab === 'home' ? copy.todayTitle : copy.nav[tabs.indexOf(tab)]}</h1>{tab === 'home' && <span className="mobile-chip today">{data?.tasks.filter(t => t.day === 'today').length ?? 0}</span>}{tab === 'clients' && <span className="mobile-label">{data?.clients.length ?? 0} {copy.active}</span>}{tab === 'tasks' && <button className="mobile-outline" disabled={!data} onClick={() => setEditor({ kind: 'task' })}><Icon name="plus" />{copy.newTask}</button>}</div>
      {tab !== 'clients' && <p className="mobile-label mobile-subtitle">{tab === 'home' ? copy.date : tab === 'analytics' ? copy.period : `${copy.open} ${data?.tasks.filter(t => !t.completed).length ?? 0} · ${copy.completed} ${data?.tasks.filter(t => t.completed).length ?? 0}`}</p>}
      {notice && <p className="mobile-notice" role="status">{notice}</p>}
      {error && <div className="mobile-error" role="alert">{copy.error}{!editor && <button onClick={() => void reload()}>{copy.retry}</button>}</div>}
      {loading && <div aria-label={copy.loading} role="status" className="mobile-skeleton"><span/><span/><span/></div>}
      {!loading && data && <>
        {tab === 'home' && <>{taskList('today', false)}<section className="mobile-section"><div className="mobile-heading"><h2>{copy.myClients}</h2><span className="mobile-label">{data.clients.length} {copy.active}</span></div><ClientList clients={data.clients.filter(c => c.id !== 'elena').slice(0, 3)} copy={copy} locale={language} edit={client => setEditor({ kind: 'client', client })} /></section><section className="mobile-promo"><h2>{copy.promo}</h2><p>{copy.promoBody}</p><button className="mobile-primary" onClick={() => setEditor({ kind: 'templates' })}>{copy.templates}</button></section></>}
        {tab === 'clients' && <><label className="mobile-search"><Icon name="search"/><input type="search" aria-label={copy.search} placeholder={copy.search} value={query} onChange={e => setQuery(e.target.value)} /></label><button className="mobile-primary mobile-add" onClick={() => setEditor({ kind: 'client' })}><Icon name="plus" />{copy.addClient}</button><ClientList clients={query || expanded ? filtered : filtered.slice(0, 4)} copy={copy} locale={language} edit={client => setEditor({ kind: 'client', client })} />{!query && !expanded && filtered.length > 4 && <button className="mobile-more" onClick={() => setExpanded(true)}>{copy.more} (+{filtered.length - 4})</button>}</>}
        {tab === 'tasks' && <><section className="mobile-section first"><h2>{copy.today}</h2>{taskList('today', true)}</section><section className="mobile-section"><h2>{copy.tomorrow}</h2>{taskList('tomorrow', true)}</section></>}
        {tab === 'analytics' && <><section className="mobile-card mobile-average"><strong>{data.clients.length ? Math.round(data.clients.reduce((sum, c) => sum + c.progress, 0) / data.clients.length) : 0}%</strong><p className="mobile-label">{copy.average}</p></section><section className="mobile-card mobile-chart"><h2>{copy.weekly}</h2><div className="mobile-bars" role="img" aria-label={copy.weeks.map((w, i) => `${w}: ${weeklyCompletion[i]}%`).join(', ')}>{weeklyCompletion.map((n, i) => <div key={i}><span style={{ height: `${n * 2}px` }}><b>{n}%</b></span><small>{copy.weeks[i]}</small></div>)}</div></section><dl className="mobile-card mobile-stats">{[historicalMetrics.sessions, historicalMetrics.assignments, data.clients.length].map((value, i) => <div key={i}><dt>{copy.metrics[i]}</dt><dd>{value}</dd></div>)}</dl><p className="mobile-label">{copy.analyticsHint}</p></>}
      </>}
    </main>
    <nav className="mobile-tabbar" aria-label={language === 'ru' ? 'Основная навигация' : 'Main navigation'}>{tabs.map((t, i) => <Link key={t} to={tabLink(t)} aria-current={tab === t ? 'page' : undefined}><Icon name={icons[i]} /><span>{copy.nav[i]}</span></Link>)}</nav>
    {editor && data && <Modal title={editor.kind === 'client' ? editor.client ? copy.editClient : copy.addClient : editor.kind === 'task' ? editor.task ? copy.editTask : copy.newTask : editor.kind === 'profile' ? copy.profile : copy.templates} close={() => { if (!busy) setEditor(null) }} copy={copy} busy={busy}>{(editor.kind === 'client' || editor.kind === 'task') ? <><EditorForm editor={editor} data={data} copy={copy} busy={busy} save={save} remove={remove}/>{error && <p role="alert" className="mobile-error">{copy.error}</p>}</> : editor.kind === 'profile' ? <div className="mobile-form"><p>{copy.demoProfile}</p><Link to={`/login${language === 'en' ? '?lang=en' : ''}`}>{copy.signOut}</Link></div> : <div className="mobile-form"><p>{copy.templateHint}</p>{data.tasks.slice(0, 3).map(t => <button className="mobile-outline" key={t.id} onClick={() => setEditor({ kind: 'task', title: t.title })}>{t.title}</button>)}</div>}</Modal>}
  </div>
}


