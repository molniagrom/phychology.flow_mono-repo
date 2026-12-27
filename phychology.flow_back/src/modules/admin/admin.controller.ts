import type { RequestHandler } from 'express'
import { parse } from 'node:querystring'
import { pool } from '../../db/pool.js'
import { AuthError } from '../auth/auth.errors.js'
import { loginSchema } from '../auth/auth.schemas.js'
import { hashSessionToken, isSessionToken } from '../auth/session.js'
import { adminSessions } from './admin.repository.js'
import { accountsQuerySchema } from './admin.schemas.js'
import { listAccounts as listAccountPage, adminAuth } from './admin.service.js'
import { adminCookie, adminCookieOptions, adminMaxAge } from './admin.session.js'
import { setAuditActor } from '../audit/audit.middleware.js'
import { auditQuerySchema } from '../audit/audit.schemas.js'
import { listAuditPage } from '../audit/audit.service.js'

const auth = adminAuth(pool)
const sessions = adminSessions(pool)

export const login: RequestHandler = async (req, res) => {
  const parsed = loginSchema.safeParse(req.body)
  if (!parsed.success) {
    const fields: Record<string, string> = {}
    for (const issue of parsed.error.issues) {
      const field = issue.path[0]
      if (field === 'email' || field === 'password') fields[field] = 'Проверьте это поле'
    }
    throw new AuthError(422, 'VALIDATION_ERROR', 'Проверьте поля формы', fields)
  }
  const previousCookie: unknown = req.cookies?.[adminCookie]
  const previousHash = isSessionToken(previousCookie) ? hashSessionToken(previousCookie) : undefined
  const result = await auth.login(parsed.data, previousHash)
  setAuditActor(res, 'ADMIN', result.admin.id)
  res.cookie(adminCookie, result.token, { ...adminCookieOptions, maxAge: adminMaxAge })
  res.status(200).json({ admin: result.admin })
}

export const me: RequestHandler = (_req, res) => {
  if (!res.locals.admin) throw new AuthError(401, 'UNAUTHENTICATED', 'Необходимо войти')
  res.status(200).json({ admin: res.locals.admin })
}

export const logout: RequestHandler = async (req, res) => {
  const token: unknown = req.cookies?.[adminCookie]
  if (isSessionToken(token)) {
    const hash = hashSessionToken(token)
    const admin = await sessions.findAdminBySession(hash)
    if (admin) setAuditActor(res, 'ADMIN', admin.id)
    await sessions.revokeAdminSession(hash)
  }
  res.clearCookie(adminCookie, adminCookieOptions)
  res.status(204).end()
}

// Express's default parser stops after 1000 segments and may silently drop a filter.
function listQuery(url: string) {
  const start = url.indexOf('?')
  return start < 0 ? {} : parse(url.slice(start + 1), '&', '=', { maxKeys: 0 })
}

export const listAccounts: RequestHandler = async (req, res) => {
  const parsed = accountsQuerySchema.safeParse(listQuery(req.originalUrl))
  if (!parsed.success) throw new AuthError(422, 'VALIDATION_ERROR', 'Проверьте параметры списка')
  res.status(200).json(await listAccountPage(pool, parsed.data))
}

export const listAuditLogs: RequestHandler = async (req, res) => {
  const parsed = auditQuerySchema.safeParse(listQuery(req.originalUrl))
  if (!parsed.success) throw new AuthError(422, 'VALIDATION_ERROR', 'Проверьте параметры журнала')
  res.status(200).json(await listAuditPage(pool, parsed.data))
}
