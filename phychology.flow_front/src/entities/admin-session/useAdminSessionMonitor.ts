import { useEffect, useState } from 'react'
import type { QueryClient, RefetchOptions } from '@tanstack/react-query'

type Options = {
  client: QueryClient
  adminId?: string
  login: boolean
  refetch: (options?: RefetchOptions) => Promise<unknown>
}

export function useAdminSessionMonitor({ client, adminId, login, refetch }: Options) {
  const [hidden, setHidden] = useState(document.hidden)

  useEffect(() => {
    const check = () => { void refetch({ cancelRefetch: false }) }
    const visibility = () => {
      if (!document.hidden) check()
      setHidden(document.hidden)
    }
    const channel = 'BroadcastChannel' in window ? new BroadcastChannel('admin-session') : null
    const sessionChanged = () => { void refetch() }
    channel?.addEventListener('message', sessionChanged)
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('focus', check)
    window.addEventListener('pageshow', check)
    return () => {
      channel?.removeEventListener('message', sessionChanged)
      channel?.close()
      window.removeEventListener('focus', check)
      window.removeEventListener('pageshow', check)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [refetch])

  useEffect(() => {
    if (!adminId || login) return
    let timer: number
    let active = true
    const schedule = () => {
      clearTimeout(timer)
      timer = window.setTimeout(() => { void refetch().then(scheduleIfActive) }, 15 * 60_000)
    }
    function scheduleIfActive() { if (active) schedule() }
    schedule()
    const unsubscribe = client.getQueryCache().subscribe(event => {
      const key = event.query.queryKey
      if (event.type === 'updated' && event.action.type === 'success' && key[0] === 'admin' && key[2] === adminId) schedule()
    })
    return () => { active = false; clearTimeout(timer); unsubscribe() }
  }, [adminId, client, login, refetch])

  return hidden
}
