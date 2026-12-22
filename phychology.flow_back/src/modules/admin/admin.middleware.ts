import type { RequestHandler } from 'express'
import { pool } from '../../db/pool.js'
import { AuthError } from '../auth/auth.errors.js'
import { hashSessionToken, isSessionToken } from '../auth/session.js'
import { adminSessions } from './admin.repository.js'
import { adminCookie } from './admin.session.js'
import type { AdminDto } from './admin.types.js'
import { setAuditActor } from '../audit/audit.middleware.js'

export function createRequireAdmin(lookup: (tokenHash: string) => Promise<AdminDto | null>): RequestHandler {
  return async (req, res, next) => {
    delete res.locals.admin
    const token: unknown = req.cookies?.[adminCookie]
    if (!isSessionToken(token)) throw new AuthError(401, 'UNAUTHENTICATED', 'Необходимо войти')
    const admin = await lookup(hashSessionToken(token))
    if (!admin) throw new AuthError(401, 'UNAUTHENTICATED', 'Необходимо войти')
    res.locals.admin = {
      id: admin.id, email: admin.email, displayName: admin.displayName, role: 'ADMIN',
    }
    setAuditActor(res, 'ADMIN', admin.id)
    next()
  }
}

const sessions = adminSessions(pool)
// Lists represent activity; background /me polling must not extend idle lifetime.
export const requireAdmin = createRequireAdmin(sessions.touchAdminSession)
export const requireAdminReadOnly = createRequireAdmin(sessions.findAdminBySession)
