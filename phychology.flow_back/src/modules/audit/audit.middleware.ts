import type { RequestHandler, Response } from 'express'
import { auditService, buildAuditEvent } from './audit.service.js'
import { auditErrorCodes, type AuditAction, type AuditErrorCode, type HttpAuditEvent } from './audit.types.js'

const routes = new Map<string, AuditAction>([
  ['GET /api/v1/admin/audit-logs', 'ADMIN_AUDIT_VIEW'],
  ['GET /api/v1/admin/accounts', 'ADMIN_ACCOUNTS_VIEW'],
  ['POST /api/v1/auth/register', 'PSYCHOLOGIST_REGISTER'],
  ['POST /api/v1/auth/login', 'PSYCHOLOGIST_LOGIN'], ['POST /api/v1/auth/logout', 'PSYCHOLOGIST_LOGOUT'],
  ['GET /api/v1/auth/me', 'PSYCHOLOGIST_SESSION_CHECK'],
  ['POST /api/v1/admin/auth/login', 'ADMIN_LOGIN'], ['POST /api/v1/admin/auth/logout', 'ADMIN_LOGOUT'],
  ['GET /api/v1/admin/auth/me', 'ADMIN_SESSION_CHECK'],
])

export function setAuditActor(res: Response, actorType: 'ADMIN' | 'PSYCHOLOGIST', id: string) {
  if (!res.locals.audit) return
  res.locals.audit.actorType = actorType
  res.locals.audit.actorId = id
}

export function setAuditError(res: Response, code: string) {
  if (res.locals.audit) {
    res.locals.audit.errorCode = auditErrorCodes.includes(code as AuditErrorCode) ? code as AuditErrorCode : 'INTERNAL_ERROR'
  }
}

export function createAuditMiddleware(record = auditService.record): RequestHandler {
  return (req, res, next) => {
    const method = req.method === 'HEAD' ? 'GET' : req.method
    const action = routes.get(`${method} ${req.path.toLowerCase().replace(/\/$/, '')}`)
    if (action) {
      res.locals.audit = { action }
      const requestId = res.locals.requestId
      res.once('finish', () => {
        try {
          const event: HttpAuditEvent = buildAuditEvent(res.locals.audit ?? { action }, res.statusCode, requestId ?? '')
          void record(event).catch(() => { console.error('audit_write_failed', requestId) })
        } catch {
          console.error('audit_write_failed', requestId)
        }
      })
    }
    next()
  }
}
