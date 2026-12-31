import { request } from '../../../shared/api/http.ts'
import { decodeUser } from '../../../entities/session/index.ts'

export type RegisterInput = { displayName: string; email: string; password: string }
export type LoginInput = { email: string; password: string }

export async function registerPsychologist(input: RegisterInput) {
  return decodeUser(await request('/auth/register', { method: 'POST', body: JSON.stringify(input) }))
}

export async function loginPsychologist(input: LoginInput) {
  return decodeUser(await request('/auth/login', { method: 'POST', body: JSON.stringify(input) }))
}

export async function logoutPsychologist(signal?:AbortSignal): Promise<void> {
  await request('/auth/logout', { method: 'POST', signal, redirect:'error',referrerPolicy:'no-referrer' })
}
