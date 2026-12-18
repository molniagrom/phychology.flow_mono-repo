import { z } from 'zod'
import { ApiError, ProtocolError } from '../../../shared/api/http.ts'
import type { Copy } from '../../../shared/i18n/copy'

const email = z.string().trim().toLowerCase().max(254).pipe(z.email())
export const registerSchema = z.object({
  displayName: z.string().trim().min(1).max(100),
  email,
  password: z.string().min(15).max(128),
  confirmPassword: z.string().min(1),
}).refine(value => value.password === value.confirmPassword, { path: ['confirmPassword'] })
export const loginSchema = z.object({ email, password: z.string().min(1).max(128) })
export type RegisterFields = z.infer<typeof registerSchema>
export type LoginFields = z.infer<typeof loginSchema>

export function authErrorMessage(error: unknown, copy: Copy): string {
  if (error instanceof ApiError) {
    if (error.status === 401) return copy.authInvalid
    if (error.status === 409) return copy.authTaken
    if (error.status === 422) return copy.authFields
    if (error.status === 429) return copy.authLimited
    if (error.status === 403) return copy.authOrigin
    if (error.status >= 500) return copy.authServer
    return copy.authFailed
  }
  if (error instanceof ProtocolError) return copy.authProtocol
  if (error instanceof TypeError) return copy.authNetwork
  return copy.authFailed
}
