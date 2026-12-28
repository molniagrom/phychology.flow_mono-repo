import { useRef, useState } from 'react'
import { getAuditLogs, type AuditEvent } from '@/entities/audit-event'
import { useAdminList } from '@/entities/admin-session/useAdminList'
import { AdminList } from '@/shared/ui/AdminList'
import type { Language } from '@/shared/i18n'
import { actionName, adminCopy, localTime } from '@/shared/i18n/adminCopy'
import { AuditDetails } from './AuditDetails'

type Filters = Parameters<typeof getAuditLogs>[0]

export function AuditResults({ filters, language, change, reset }: {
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
      empty={Object.entries(filters).some(([key, value]) => value && !['page','limit'].includes(key))
        ? <>{c.none} <button onClick={reset}>{c.reset}</button></> : c.noLogs}
      columns={[
        [c.time, item => localTime(language, item.createdAt)],
        [c.actorType, item => <>{c[item.actorType]} {item.actorId && <small>{item.actorId.slice(0,8)}…</small>}</>],
        [c.action, item => actionName(c, item.action)],
        [c.outcome, item => <span className={'ad-result ' + item.outcome}>{c[item.outcome]}</span>],
        [c.tools, item => <button onClick={e => { trigger.current = e.currentTarget; select(item) }}>{c.details}</button>],
      ]} />
    {selected && <AuditDetails item={selected} language={language} close={closeDetails} />}
  </>
}
