import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { actions, actors, outcomes } from '@/shared/config/audit'
import { getAuditLogs, parseAudit, type AuditEvent } from '@/entities/audit-event'
import { useAdminList } from '@/entities/admin-session/useAdminList'
import { AdminList } from '@/shared/ui/AdminList'
import type { Language } from '@/shared/i18n'
import { actionName, adminCopy, localTime } from '@/shared/i18n/adminCopy'

function Details({ item, language, close }: { item: AuditEvent; language: Language; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const c = adminCopy[language]
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  const fields = [
    [c.eventId, item.id], [c.time, localTime(language, item.createdAt)],
    [c.actorType, c[item.actorType]], [c.actorId, item.actorId],
    [c.resource, item.resourceType === 'ADMIN' || item.resourceType === 'USER' ? c[item.resourceType] : item.resourceType],
    [c.resourceId, item.resourceId], [c.action, actionName(c, item.action)], [c.outcome, c[item.outcome]],
    ['HTTP', item.httpStatus], [c.error, item.errorCode], [c.requestId, item.requestId],
  ]
  return <dialog ref={ref} aria-labelledby="event-title" onCancel={close} onKeyDown={e => {
    // The close button is the only tab stop in this read-only dialog.
    if (e.key === 'Tab') {
      e.preventDefault()
      e.currentTarget.querySelector('button')?.focus()
    }
  }}>
    <div className="ad-heading"><h2 id="event-title">{c.details}</h2><button onClick={close}>{c.close}</button></div>
    <dl>{fields.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value ?? '—'}</dd></div>)}</dl>
  </dialog>
}

type Filters = NonNullable<ReturnType<typeof parseAudit>>
function Results({ filters, language, change, reset }: {
  filters: Filters; language: Language; change: (page: number) => void; reset: () => void
}) {
  const query = useAdminList('audit', filters, signal => getAuditLogs(filters, signal))
  const [selected, select] = useState<AuditEvent | null>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  function closeDetails() {
    select(null)
    requestAnimationFrame(() => trigger.current?.focus())
  }
  const c = adminCopy[language]
  return <>
    <div className="ad-summary">
      <span>{query.data && c.total + ' · ' + query.data.total}</span>
      <button disabled={query.isFetching} onClick={() => void query.refetch()}>{c.refresh}</button>
    </div>
    <AdminList c={c} query={query} change={change}
      empty={Object.entries(filters).some(([k,v]) => v && !['page','limit'].includes(k))
        ? <>{c.none} <button onClick={reset}>{c.reset}</button></> : c.noLogs}
      columns={[
        [c.time, item => localTime(language, item.createdAt)],
        [c.actorType, item => <>{c[item.actorType]} {item.actorId && <small>{item.actorId.slice(0,8)}…</small>}</>],
        [c.action, item => actionName(c, item.action)],
        [c.outcome, item => <span className={'ad-result ' + item.outcome}>{c[item.outcome]}</span>],
        [c.tools, item => <button onClick={e => { trigger.current = e.currentTarget; select(item) }}>{c.details}</button>],
      ]} />
    {selected && <Details item={selected} language={language} close={closeDetails} />}
  </>
}

export function AdminAuditPage({ language }: { language: Language }) {
  const [params] = useSearchParams()
  return <AuditView key={params.toString()} language={language} />
}

function AuditView({ language }: { language: Language }) {
  const c = adminCopy[language]
  const [params, setParams] = useSearchParams()
  const filters = parseAudit(params)
  const [invalid, setInvalid] = useState(false)
  const form = useRef<HTMLFormElement>(null)
  function apply(next: URLSearchParams) {
    if (language === 'en') next.set('lang', 'en')
    const valid = !!parseAudit(next)
    setInvalid(!valid)
    if (valid) setParams(next)
  }
  function reset() {
    apply(new URLSearchParams())
    form.current?.reset()
  }
  if (!filters) return <>
    <h1>{c.logs}</h1>
    <div className="ad-state" role="alert">{c.filterError} <button onClick={reset}>{c.reset}</button></div>
  </>
  return <>
    <h1>{c.logs}</h1>
    <form className="ad-filters" ref={form} onSubmit={e => {
      e.preventDefault()
      const next = new URLSearchParams()
      new FormData(e.currentTarget).forEach((value, name) => {
        if (typeof value === 'string' && value.trim()) next.set(name, value.trim())
      })
      apply(next)
    }}>
      {(['from','to'] as const).map(key => <label key={key}>{c[key]}<input name={key} type="date" defaultValue={params.get(key) ?? ''} /></label>)}
      {([['action', actions], ['actorType', actors], ['outcome', outcomes]] as const).map(([key, options]) =>
        <label key={key}>{c[key]}<select name={key} defaultValue={params.get(key) ?? ''}>
          <option value="">{c.all}</option>{options.map(code => <option key={code} value={code}>{c[code]}</option>)}
        </select></label>)}
      {(['actorId','requestId'] as const).map(key => <label key={key}>{c[key]}<input name={key} placeholder="UUID" defaultValue={params.get(key) ?? ''} /></label>)}
      <div className="ad-actions"><button className="ad-primary">{c.apply}</button><button type="button" onClick={reset}>{c.reset}</button></div>
    </form>
    {invalid && <p role="alert">{c.filterError}</p>}
    <Results language={language} filters={filters} reset={reset} change={page => {
      const next = new URLSearchParams(params)
      next.set('page', String(page))
      apply(next)
    }} />
  </>
}
