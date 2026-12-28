import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { getAdminAccounts } from '@/entities/admin-account'
import { useAdminList } from '@/entities/admin-session/useAdminList'
import { adminPaths } from '@/shared/config/adminPaths'
import type { Site } from '@/shared/config'
import type { Language } from '@/shared/i18n'
import { adminCopy, localTime, type AdminCopy } from '@/shared/i18n/adminCopy'
import { AdminList } from '@/shared/ui/AdminList'

function CopyId({ id, c }: { id: string; c: AdminCopy }) {
  const [status, setStatus] = useState('')
  async function copy() {
    try { await navigator.clipboard.writeText(id); setStatus(c.copied) }
    catch { setStatus(id) }
  }
  return <><button onClick={copy}>{c.copy}</button>{status && <span role="status">{status}</span>}</>
}

export function AdminAccountsPage({ site, language }: { site: Site; language: Language }) {
  const c = adminCopy[language]
  const [draft, setDraft] = useState('')
  const [filters, setFilters] = useState({ page: 1, search: '' })
  useEffect(() => {
    if (draft.trim() === filters.search) return
    const timer = setTimeout(() => setFilters({ page: 1, search: draft.trim() }), 300)
    return () => clearTimeout(timer)
  }, [draft, filters.search])
  const query = useAdminList('accounts', filters, signal => getAdminAccounts(filters.page, filters.search, signal))
  return <>
    <div className="ad-heading"><h1>{c.accounts}</h1>{query.isSuccess && !query.isFetching && <span>{c.total} · {query.data.total}</span>}</div>
    <input type="search" aria-label={c.search} placeholder={c.search} value={draft} maxLength={254} onChange={e => setDraft(e.target.value)} />
    <AdminList c={c} query={query} change={page => setFilters({ ...filters, page })}
      empty={filters.search ? <>{c.none} <button onClick={() => setDraft('')}>{c.reset}</button></> : c.empty}
      columns={[
        [c.name, item => <strong>{item.displayName}</strong>], [c.email, item => item.email],
        [c.role, () => c.PSYCHOLOGIST], [c.registered, item => localTime(language, item.createdAt)],
        [c.tools, item => <div className="ad-actions"><CopyId id={item.id} c={c} />
          <Link to={site.link(adminPaths.logs + '?actorType=PSYCHOLOGIST&actorId=' + item.id)}>{c.journal} →</Link></div>],
      ]} />
  </>
}
