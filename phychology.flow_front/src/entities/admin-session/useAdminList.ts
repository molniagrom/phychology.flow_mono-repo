import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useOutletContext } from 'react-router'
import { ApiError } from '@/shared/api'
import { replaceAdmin, type Admin } from './index'

export function useAdminList<T>(scope: 'accounts' | 'audit', filters: object, load: (signal: AbortSignal) => Promise<T>) {
  const admin = useOutletContext<Admin>()
  const client = useQueryClient()
  return useQuery({
    queryKey: ['admin', scope, admin.id, filters],
    queryFn: async ({ signal }) => {
      try { return await load(signal) }
      catch (error) {
        if (!signal.aborted && error instanceof ApiError && error.status === 401) replaceAdmin(client, null)
        throw error
      }
    },
    gcTime: 0, retry: false, networkMode: 'always', refetchOnWindowFocus: false, refetchOnReconnect: false,
  })
}
