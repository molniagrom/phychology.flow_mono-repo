import {middlewareSession,runLock} from './psych-lock.service.js'
import type { RequestHandler } from 'express'
import { AuthError } from './auth.errors.js'
import { loginSchema, registerSchema } from './auth.schemas.js'
import * as authService from './auth.service.js'
import { findUserBySession, revokeSession } from './auth.repository.js'
import { hashSessionToken, isSessionToken, SESSION_TTL_MS, sessionCookieOptions } from './session.js'
import { setAuditActor } from '../audit/audit.middleware.js'

function validationFields(issues: { path: PropertyKey[] }[]): Record<string, string> {
  const fields: Record<string, string> = {}
  for (const issue of issues) {
    const field = issue.path[0]
    if (typeof field !== 'string' || !['displayName', 'email', 'password'].includes(field) || fields[field]) continue
    fields[field] = field === 'email' ? 'Проверьте адрес почты' : 'Проверьте это поле'
  }
  return fields
}

export const register: RequestHandler = async (req, res) => {
  const parsed = registerSchema.safeParse(req.body)
  if (!parsed.success) {
    throw new AuthError(422, 'VALIDATION_ERROR', 'Проверьте поля формы', validationFields(parsed.error.issues))
  }
  const user = await authService.register(parsed.data)
  if (res.locals.audit) {
    res.locals.audit.resourceType = 'USER'
    res.locals.audit.resourceId = user.id
  }
  res.status(201).json({ user })
}

export const login: RequestHandler = async (req, res) => {
  const parsed = loginSchema.safeParse(req.body)
  if (!parsed.success) {
    throw new AuthError(422, 'VALIDATION_ERROR', 'Проверьте поля формы', validationFields(parsed.error.issues))
  }
  const previousCookie: unknown = req.cookies?.pf_session
  const previousTokenHash = isSessionToken(previousCookie) ? hashSessionToken(previousCookie) : undefined
  const result = await authService.login(parsed.data, previousTokenHash)
  setAuditActor(res, 'PSYCHOLOGIST', result.user.id)
  res.cookie('pf_session', result.token, { ...sessionCookieOptions, maxAge: SESSION_TTL_MS })
  res.status(200).json({ user: result.user })
}

export const me: RequestHandler = async (req, res) => {
  const user = res.locals.user
  if (!user) throw new AuthError(401, 'UNAUTHENTICATED', 'Необходимо войти')
  res.status(200).json({ user:await runLock(service=>service.me(req.cookies?.pf_session,user.id)) })
}

export const requirePsychologist: RequestHandler = async (req, res, next) => {
  const token: unknown = req.cookies?.pf_session
  if (!isSessionToken(token)) throw new AuthError(401, 'UNAUTHENTICATED', 'Необходимо войти')
  const user = await middlewareSession(token)
  if (!user) throw new AuthError(401, 'UNAUTHENTICATED', 'Необходимо войти')
  if (user.role !== 'PSYCHOLOGIST') throw new AuthError(403, 'FORBIDDEN', 'Доступ запрещён')
  res.locals.user = {
    id: user.id,
    displayName: user.displayName,
    email: user.email,
    role: 'PSYCHOLOGIST',
  }
  setAuditActor(res, 'PSYCHOLOGIST', user.id)
  next()
}

export const logout: RequestHandler = async (req, res) => {
  const token: unknown = req.cookies?.pf_session
  if (isSessionToken(token)) {
    const hash = hashSessionToken(token)
    const user = await findUserBySession(hash)
    if (user?.role === 'PSYCHOLOGIST') setAuditActor(res, 'PSYCHOLOGIST', user.id)
    await revokeSession(hash)
  }
  // The revoked cookie is inert. A delayed clear could delete a newer login cookie.
  res.status(204).end()
}
