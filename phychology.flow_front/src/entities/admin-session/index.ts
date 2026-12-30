import { z } from 'zod'
import { queryOptions, type QueryClient } from '@tanstack/react-query'
import { ApiError, request } from '../../shared/api/http.ts'
import { profile, decode } from '../../shared/api/validation.ts'
import { clearTemplateCache } from '../test-template/templateCache.ts'

const schema = z.object({ admin: profile.extend({ role: z.literal('ADMIN') }) })
export type Admin = z.infer<typeof schema>['admin']
export const decodeAdmin = (data: unknown) => decode(schema, data).admin
export const ADMIN_SESSION_KEY = ['admin', 'session'] as const
export const ADMIN_LOGOUT_KEY = ['admin', 'logout'] as const
export const adminSession = queryOptions({
  queryKey: ADMIN_SESSION_KEY, retry: false, staleTime: 0, gcTime: 0,
  refetchOnMount: 'always', refetchOnWindowFocus: false, networkMode: 'always',
  queryFn: async ({ signal }) => {
    try { return decodeAdmin(await request('/admin/auth/me', { signal })) }
    catch (error) {
      if (error instanceof ApiError && error.status === 401) return null
      throw error
    }
  },
})

export function replaceAdmin(client: QueryClient, admin: Admin | null) {
  void client.cancelQueries({ queryKey: ['admin'] })
  client.setQueryData(ADMIN_SESSION_KEY, admin)
  client.removeQueries({ predicate: q => q.queryKey[0] === 'admin' && q.queryKey[1] !== 'session' })
  void clearTemplateCache(client,'ADMIN',admin?.id)
}
