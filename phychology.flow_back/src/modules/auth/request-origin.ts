import type { RequestHandler } from 'express'
import { AuthError } from './auth.errors.js'

/** Only explicitly safe methods bypass the exact Origin check. */
export function isRequestOriginAllowed(
  method: string,
  origin: string | undefined,
  expectedOrigin: string | undefined,
): boolean {
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true
  return Boolean(expectedOrigin) && origin === expectedOrigin
}

export const requireSameOrigin: RequestHandler = (req, _res, next) => {
  if (!isRequestOriginAllowed(req.method, req.get('Origin'), process.env.APP_ORIGIN)) {
    next(new AuthError(403, 'ORIGIN_FORBIDDEN', 'Запрос отклонён'))
    return
  }
  next()
}
