import { useEffect } from 'react'
import { useIsMutating, useQuery, useQueryClient } from '@tanstack/react-query'
import { Navigate, Outlet } from 'react-router'
import { adminSession, ADMIN_LOGOUT_KEY } from '@/entities/admin-session'
import { clearTemplateCache } from '@/entities/test-template/templateCache'
import { useAdminSessionMonitor } from '@/entities/admin-session/useAdminSessionMonitor'
import { adminPaths } from '@/shared/config/adminPaths'
import { errorText, type AdminCopy } from '@/shared/i18n/adminCopy'
import type { Site } from '@/shared/config'
import '@/widgets/admin-layout/styles/admin.css'

export function AdminGuard({ site, c, login = false }: { site: Site; c: AdminCopy; login?: boolean }) {
  const { data, isFetching, isPending, isFetchedAfterMount, error, refetch } = useQuery(adminSession)
  const client = useQueryClient()
  const hidden = useAdminSessionMonitor({ client, adminId: data?.id, login, refetch })
  const retiring = useIsMutating({mutationKey:ADMIN_LOGOUT_KEY,exact:true})>0
  const busy = isPending || isFetching || hidden || retiring
  useEffect(()=>{if(!busy&&!login)void clearTemplateCache(client,'ADMIN',error?undefined:data?.id)},[busy,login,client,error,data?.id])
  if (error && !busy) return <main className="admin-login"><div role="alert">{errorText(c, error)} <button onClick={() => void refetch()}>{c.retry}</button></div></main>
  if (!busy && login === Boolean(data)) return <Navigate replace to={site.link(data ? adminPaths.accounts : adminPaths.login)} />
  return <>
    {busy && <main className="admin-login"><p role="status">{c.check}</p></main>}
    {!isPending && (isFetchedAfterMount || !busy) && login !== Boolean(data) && <div hidden={busy} key={data?.id}><Outlet context={data ? {...data,sessionVerified:!busy} : data} /></div>}
  </>
}
