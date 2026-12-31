import {announcePsychologistLock} from './psychologistLockNotice.ts'

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly fields: Record<string, string>
  constructor(status: number, code: string, fields: Record<string, string> = {}) {
    super(code)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.fields = fields
  }
}

export class ProtocolError extends Error {
  constructor() {
    super('Unexpected API response')
    this.name = 'ProtocolError'
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const baseUrl = (import.meta.env?.VITE_API_BASE_URL || '/api/v1').replace(/\/$/, '')

export async function request(path: string, init: RequestInit = {}): Promise<unknown> {
  const headers = new Headers(init.headers)
  headers.set('Accept', 'application/json')
  if (init.body !== undefined) headers.set('Content-Type', 'application/json')
  const response = await fetch(`${baseUrl}${path}`, {
    ...init, headers, credentials: 'include', cache: 'no-store',
  })
  if (response.status === 204) return undefined
  const body = await response.text()
  let data: unknown
  try { data = JSON.parse(body) } catch {
    if (!response.ok) throw new ApiError(response.status, 'HTTP_ERROR')
    throw new ProtocolError()
  }
  if (!response.ok) {
    const detail = isRecord(data) && isRecord(data.error) ? data.error : {}
    const fields: Record<string, string> = {}
    if (isRecord(detail.fields)) {
      for (const [name, message] of Object.entries(detail.fields)) {
        if (typeof message === 'string') fields[name] = message
      }
    }
    const code = typeof detail.code === 'string' ? detail.code : 'HTTP_ERROR'
    announcePsychologistLock(path,response.status,code)
    throw new ApiError(response.status, code, fields)
  }
  return data
}
