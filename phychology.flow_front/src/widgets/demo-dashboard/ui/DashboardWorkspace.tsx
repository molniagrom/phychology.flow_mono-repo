import { Icon } from '@/shared/ui'
import type { Language } from '@/shared/i18n'
import { dashboardCopy } from '../model/dashboardCopy'
import { mobileCopy } from '../model/mobileCopy'
import type { Client, Snapshot, Task } from '../model/types'
import type { Editor } from './mobile/Editor'
import { historicalMetrics, weeklyCompletion } from '../model/mockService'
type ListProps = { data: Snapshot; language: Language; query: string; edit: (editor: Editor) => void }
export function DashboardClients({ data, language, query, edit }: ListProps) {
  const copy = dashboardCopy[language]
  const matches = data.clients.filter(c => c.name.toLocaleLowerCase(language).includes(query.trim().toLocaleLowerCase(language)))
  return <><ul className="dashboard-client-list">{matches.map(client => <li key={client.id}><button className="dashboard-client" onClick={() => edit({ kind: 'client', client })}><span className="dashboard-initial blue" aria-hidden="true">{client.name[0]}</span><span className="dashboard-client-meta"><b>{client.name}</b><span><Icon name="calendar" />{copy.nextSession}: {formatSession(client, language, copy.notScheduled)}</span></span><span className="dashboard-client-progress"><progress value={client.progress} max={100} aria-label={copy.progressInfo} /><b>{client.progress}%</b></span><span className="dashboard-client-chevron"><Icon name="chevron" /></span></button></li>)}</ul>{!matches.length && <p className="dashboard-empty">{copy.noMatches}</p>}</>
}
function formatSession(client: Client, language: Language, fallback: string) {
  const value = new Date(`${client.session}T12:00:00Z`)
  return client.session && Number.isFinite(value.getTime()) ? new Intl.DateTimeFormat(language, { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(value) : fallback
}
export function DashboardTasks({ data, language, query, edit, busy, toggle, day }: ListProps & { busy: boolean; toggle: (task: Task) => void; day: Task['day'] }) {
  const copy = dashboardCopy[language]
  const more = mobileCopy[language]
  const tasks = data.tasks.filter(t => t.day === day && `${t.title} ${data.clients.find(c => c.id === t.clientId)?.name ?? ''}`.toLocaleLowerCase(language).includes(query.trim().toLocaleLowerCase(language)))
  return <><ul className="dashboard-task-list">{tasks.map(task => <li key={task.id}><div className={`dashboard-task ${task.completed ? 'is-completed' : ''}`}><span className="dashboard-checkbox"><input type="checkbox" checked={task.completed} disabled={busy} aria-label={`${task.title}: ${copy.completed}`} onChange={() => toggle(task)} /><Icon name="check" /></span><span className="dashboard-tile blue"><Icon name={task.icon} /></span><button className="dashboard-task-meta dashboard-task-editor" onClick={() => edit({ kind: 'task', task })}><b>{task.title}</b><span>{data.clients.find(c => c.id === task.clientId)?.name}</span></button><span className="dashboard-task-status">{task.completed ? copy.completed : day === 'today' ? copy.today : more.tomorrow}</span></div></li>)}</ul>{!tasks.length && <p className="dashboard-empty">{copy.noMatches}</p>}</>
}
export function DashboardAnalytics({ data, language }: { data: Snapshot; language: Language }) {
  const copy = mobileCopy[language]
  const average = data.clients.length ? Math.round(data.clients.reduce((sum, client) => sum + client.progress, 0) / data.clients.length) : 0
  return <><div className="dashboard-lists"><section className="dashboard-card dashboard-analytics-average"><strong>{average}%</strong><p>{copy.average}</p></section><section className="dashboard-card dashboard-list-card"><h2>{copy.weekly}</h2><div className="dashboard-chart" role="img" aria-label={copy.weeks.map((week, i) => `${week}: ${weeklyCompletion[i]}%`).join(', ')}>{weeklyCompletion.map((value, i) => <div key={i}><span style={{ height: `${value * 2}px` }}><b>{value}%</b></span><small>{copy.weeks[i]}</small></div>)}</div></section></div><dl className="dashboard-card dashboard-analytics-stats">{[historicalMetrics.sessions, historicalMetrics.assignments, data.clients.length].map((value, i) => <div key={i}><dt>{copy.metrics[i]}</dt><dd>{value}</dd></div>)}</dl><p>{copy.analyticsHint}</p></>
}

