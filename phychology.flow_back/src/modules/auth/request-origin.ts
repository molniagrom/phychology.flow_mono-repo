import type { RequestHandler } from 'express'
import { AuthError } from './auth.errors.js'

/** Only explicitly safe methods bypass the exact Origin check. */
export function isRequestOriginAllowed(
  method: string,
  origin: string | undefined,
  expectedOrigin: string | undefined,
  environment?: string,
  devOrigin?: string,
): boolean {
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true
  if (!expectedOrigin || !origin) return false
  if (origin === expectedOrigin) return true
  return environment === 'development' && origin === devOrigin &&
    /^http:\/\/(localhost|127\.0\.0\.1):\d{1,5}$/.test(origin)
}

export const requireSameOrigin: RequestHandler = (req, _res, next) => {
  if (!isRequestOriginAllowed(
    req.method, req.get('Origin'), process.env.APP_ORIGIN,
    process.env.NODE_ENV, process.env.DEV_APP_ORIGIN,
  )) {
    next(new AuthError(403, 'ORIGIN_FORBIDDEN', 'Запрос отклонён'))
    return
  }
  next()
}
