import { createHash, randomBytes } from 'node:crypto'

export const SESSION_TTL_MS = 24 * 60 * 60 * 1000

export const newSessionToken = () => randomBytes(32).toString('hex')
export const hashSessionToken = (token: string) => createHash('sha256').update(token).digest('hex')
export const isSessionToken = (token: unknown): token is string =>
  typeof token === 'string' && /^[a-f\d]{64}$/i.test(token)

export const sessionCookieOptions = {
  httpOnly: true,
  sameSite: 'lax',
  secure: process.env.NODE_ENV === 'production',
  path: '/',
} as const
