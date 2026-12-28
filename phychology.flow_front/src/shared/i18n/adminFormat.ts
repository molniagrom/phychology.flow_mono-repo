import { ApiError, ProtocolError } from '../api/http.ts'
import { actions } from '../config/audit.ts'
import type { AdminCopy } from './adminCopy.ts'
import type { Language } from './copy.ts'

export function actionName(c: AdminCopy, value: string) {
  const key = actions.find(action => action === value)
  return key ? c[key] : c.other + ' (' + value + ')'
}

export function localTime(lang: Language, iso: string) {
  return new Intl.DateTimeFormat(lang === 'ru' ? 'ru-RU' : 'en-GB', { dateStyle: 'short', timeStyle: 'medium' }).format(new Date(iso))
}

export function errorText(c: AdminCopy, error: unknown) {
  if (error instanceof ProtocolError) return c.protocol
  if (!(error instanceof ApiError)) return c.network
  switch (error.status) {
    case 401: return c.wrong
    case 403: return c.denied
    case 422: return c.invalid
    case 429: return c.later
    case 400: case 413: case 415: return c.format
    default: return c.server
  }
}
