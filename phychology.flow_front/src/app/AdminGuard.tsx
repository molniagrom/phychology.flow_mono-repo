import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Navigate, Outlet } from 'react-router'
import { adminSession } from '@/entities/admin-session'
import { adminPaths } from '@/shared/config/adminPaths'
import { errorText, type AdminCopy } from '@/shared/i18n/adminCopy'
import type { Site } from '@/shared/config'
import '@/widgets/admin-layout/styles/admin.css'

export function AdminGuard({ site, c, login = false }: { site: Site; c: AdminCopy; login?: boolean }) {
  const { data, isFetching, isPending, isFetchedAfterMount, error, refetch } = useQuery(adminSession)
  const client = useQueryClient()
  const [hidden, setHidden] = useState(document.hidden)
  useEffect(() => {
    const check = () => { void refetch({ cancelRefetch: false }) }
    const visibility = () => {
      if (!document.hidden) check()
      setHidden(document.hidden)
    }
    const channel = 'BroadcastChannel' in window ? new BroadcastChannel('admin-session') : null
    // A session change invalidates even a check already in flight.
    channel?.addEventListener('message', () => { void refetch() })
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('focus', check)
    window.addEventListener('pageshow', check)
    return () => {
      channel?.close()
      window.removeEventListener('focus', check)
      window.removeEventListener('pageshow', check)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [refetch])
  useEffect(() => {
    if (!data || login) return
    let timer: number
    const schedule = () => {
      clearTimeout(timer)
      timer = window.setTimeout(() => { void refetch().then(scheduleIfActive) }, 15 * 60_000)
    }
    let active = true
    function scheduleIfActive() { if (active) schedule() }
    schedule()
    const unsubscribe = client.getQueryCache().subscribe(event => {
      const key = event.query.queryKey
      if (event.type === 'updated' && event.action.type === 'success' && key[0] === 'admin' && key[2] === data.id) schedule()
    })
    return () => { active = false; clearTimeout(timer); unsubscribe() }
  }, [client, data, login, refetch])
  const busy = isPending || isFetching || hidden
  if (error && !busy) return <main className="admin-login"><div role="alert">{errorText(c, error)} <button onClick={() => void refetch()}>{c.retry}</button></div></main>
  if (!busy && login === Boolean(data)) return <Navigate replace to={site.link(data ? adminPaths.accounts : adminPaths.login)} />
  return <>
    {busy && <main className="admin-login"><p role="status">{c.check}</p></main>}
    {!isPending && (isFetchedAfterMount || !busy) && login !== Boolean(data) && <div hidden={busy} key={data?.id}><Outlet context={data} /></div>}
  </>
}
