import { z } from 'zod'
import { getPage } from '../../shared/api/pagination.ts'
import { actions, actors, outcomes } from '../../shared/config/audit.ts'

const event = z.object({
  id: z.uuid(), actorType: z.enum(actors), actorId: z.uuid().nullable(),
  action: z.string().min(1), outcome: z.enum(outcomes), resourceType: z.string().nullable(),
  resourceId: z.uuid().nullable(), errorCode: z.string().nullable(), httpStatus: z.int().nullable(),
  requestId: z.uuid(), createdAt: z.iso.datetime(),
})
export type AuditEvent = z.infer<typeof event>
const day = z.iso.date().refine(v => !v.startsWith('0000'))
const filters = z.strictObject({
  actorType: z.enum(actors).optional(), actorId: z.uuid().optional(), action: z.enum(actions).optional(),
  requestId: z.uuid().optional(), outcome: z.enum(outcomes).optional(),
  from: day.optional(), to: day.optional(),
  page: z.string().regex(/^[1-9]\d*$/).default('1').transform(Number).refine(n => Number.isSafeInteger((n - 1) * 50)),
}).refine(v => !v.from || !v.to || v.from <= v.to)

export function boundary(date: string, next = false) {
  const [year, month, day] = date.split('-').map(Number)
  const value = new Date(2000, 0, 1)
  value.setFullYear(year, month - 1, day + Number(next))
  value.setHours(0, 0, 0, 0)
  return value.toISOString()
}

export function parseAudit(params: URLSearchParams) {
  const copy = new URLSearchParams(params)
  copy.delete('lang')
  const raw = Object.fromEntries(copy)
  if (Object.keys(raw).length !== copy.size) return null
  const parsed = filters.safeParse(raw)
  if (!parsed.success) return null
  const { from, to, ...rest } = parsed.data
  const start = from && boundary(from)
  const end = to && boundary(to, true)
  if ([start, end].some(v => v && (v.length !== 24 || v.startsWith('0000')))) return null
  return { ...rest, from: start, to: end, limit: 50 }
}
export function getAuditLogs(input: NonNullable<ReturnType<typeof parseAudit>>, signal: AbortSignal) {
  return getPage('/admin/audit-logs', event, input, signal)
}
