import { z } from 'zod'
import type { QueryClient } from '@tanstack/react-query'
import { request, ProtocolError } from '../../../shared/api/http.ts'
import { decodeAdmin, replaceAdmin } from '../../../entities/admin-session/index.ts'

export const loginSchema = z.object({ email: z.string().trim().max(254).pipe(z.email()), password: z.string().min(1).max(128) })
function publish() {
  if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
    const channel = new BroadcastChannel('admin-session')
    channel.postMessage('changed')
    channel.close()
  }
}
export async function loginAdmin(client: QueryClient, fields: z.infer<typeof loginSchema>) {
  const body = JSON.stringify(loginSchema.parse(fields))
  const admin = decodeAdmin(await request('/admin/auth/login', { method: 'POST', body }))
  replaceAdmin(client, admin)
  publish()
}
export async function logoutAdmin(client: QueryClient) {
  const body = await request('/admin/auth/logout', { method: 'POST' })
  if (body !== undefined) throw new ProtocolError()
  replaceAdmin(client, null)
  publish()
}
