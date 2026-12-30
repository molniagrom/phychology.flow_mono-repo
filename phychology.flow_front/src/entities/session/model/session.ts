import { queryOptions } from '@tanstack/react-query'
import { z } from 'zod'
import { ApiError, ProtocolError, request } from '../../../shared/api/http.ts'

const userSchema = z.object({
  id: z.uuid(), displayName: z.string().min(1), email: z.email(), role: z.literal('PSYCHOLOGIST'),
})
const responseSchema = z.object({ user: userSchema })
export type SessionUser = z.infer<typeof userSchema>
export const SESSION_KEY = ['session', 'me'] as const
export const PSYCHOLOGIST_LOGOUT_KEY = ['psychologist', 'logout'] as const

export function decodeUser(data: unknown): SessionUser {
  const parsed = responseSchema.safeParse(data)
  if (!parsed.success) throw new ProtocolError()
  return parsed.data.user
}

export async function getSession(signal?: AbortSignal): Promise<SessionUser | null> {
  try { return decodeUser(await request('/auth/me', { signal })) } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null
    throw error
  }
}

export const sessionOptions = queryOptions({
  queryKey: SESSION_KEY,
  queryFn: ({ signal }) => getSession(signal),
  retry: false,
  staleTime: 0,
  refetchOnMount: 'always',
  refetchOnWindowFocus: true,
})
