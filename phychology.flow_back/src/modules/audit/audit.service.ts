import { z } from 'zod'
import { Pool } from 'pg'
import { insertHttpAuditEvent, readAuditLogs } from './audit.repository.js'
import { inTransaction } from '../admin/admin.repository.js'
import type { AuditQuery } from './audit.schemas.js'
import { auditActions, auditErrorCodes, type AuditContext, type HttpAuditEvent } from './audit.types.js'

export async function listAuditPage(pool: Pool, input: AuditQuery) {
  return inTransaction(pool, async client => {
    await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY')
    const { items, total } = await readAuditLogs(client, input)
    return { items, page: input.page, limit: input.limit, total }
  })
}

const eventSchema = z.strictObject({
  actorType: z.enum(['ADMIN', 'PSYCHOLOGIST', 'GUEST']), actorId: z.uuid().nullable(),
  action: z.enum(auditActions), resourceType: z.enum(['ADMIN', 'USER']).nullable(), resourceId: z.uuid().nullable(),
  outcome: z.enum(['SUCCESS', 'FAILURE', 'DENIED']), errorCode: z.enum(auditErrorCodes).nullable(),
  httpStatus: z.number().int().min(100).max(599), requestId: z.uuid(),
}).refine(event => (event.actorType === 'GUEST') === (event.actorId === null))
  .refine(event => (event.resourceType === null) === (event.resourceId === null))

export function buildAuditEvent(context: AuditContext, status: number, requestId: string): HttpAuditEvent {
  const code = context.errorCode ?? null
  let action = context.action
  if (status >= 500) action = 'API_ERROR'
  else if (status === 429) action = 'RATE_LIMITED'
  else if (code === 'UNAUTHENTICATED' || code === 'FORBIDDEN' || code === 'ORIGIN_FORBIDDEN') action = 'ACCESS_DENIED'
  const authenticated = context.actorType !== undefined && context.actorId !== undefined
  // Whitelist fields: never spread locals, a request, a database row, or an error.
  return eventSchema.parse({
    actorType: authenticated ? context.actorType : 'GUEST', actorId: authenticated ? context.actorId : null,
    action, resourceType: context.resourceType ?? null, resourceId: context.resourceId ?? null,
    outcome: status >= 200 && status < 300 ? 'SUCCESS'
      : action === 'ACCESS_DENIED' || status === 403 || status === 429 ? 'DENIED' : 'FAILURE',
    errorCode: status >= 500 ? 'INTERNAL_ERROR' : status === 429 ? 'RATE_LIMITED' : code,
    httpStatus: status, requestId,
  })
}

// Bound background work: a database outage must not create an unlimited promise/connection queue.
export function createAuditService(storage: Pool) {
  const pending = new Set<Promise<void>>()
  return {
    record(event: HttpAuditEvent): Promise<void> {
      if (pending.size >= 100) return Promise.reject(new Error('Audit capacity exceeded'))
      const parsed = eventSchema.parse(event)
      // A single INSERT is atomic; CLI audit still uses its caller's transaction.
      const task = insertHttpAuditEvent(storage, parsed)
      pending.add(task)
      void task.then(() => pending.delete(task), () => pending.delete(task))
      return task
    },
    async flush(): Promise<void> {
      while (pending.size) await Promise.allSettled([...pending])
    },
  }
}

const connectionString = process.env.DATABASE_URL
if (!connectionString) throw new Error('DATABASE_URL is required')
export const auditPool = new Pool({
  connectionString, max: 2, connectionTimeoutMillis: 1000,
  statement_timeout: 2000, lock_timeout: 500, allowExitOnIdle: true,
})
// Idle connection failures have no request context; never log the raw database error.
auditPool.on('error', () => { console.error('audit_connection_failed') })
export const auditService = createAuditService(auditPool)
