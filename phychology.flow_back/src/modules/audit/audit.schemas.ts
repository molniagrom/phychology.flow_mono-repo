import { z } from 'zod'
import { hasSafeOffset, pagination } from '../admin/admin.schemas.js'
import { auditActions } from './audit.types.js'

// Compare UTC timestamps at PostgreSQL precision without truncating to JS milliseconds.
const utc = z.iso.datetime().pipe(z.string().regex(/^(?!0000-)\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?Z$/))
  .transform(value => value.slice(0, 19) + '.' + value.slice(20, -1).padEnd(6, '0') + 'Z')

export const auditQuerySchema = z.strictObject({
  ...pagination(50),
  actorType: z.enum(['ADMIN', 'PSYCHOLOGIST', 'GUEST', 'SYSTEM']).optional(),
  actorId: z.uuid().optional(),
  action: z.enum(auditActions).optional(),
  outcome: z.enum(['SUCCESS', 'FAILURE', 'DENIED']).optional(),
  requestId: z.uuid().optional(),
  from: utc.optional(),
  to: utc.optional(),
}).refine(hasSafeOffset, { path: ['page'] })
  .refine(({ from, to }) => !from || !to || from < to, { path: ['to'] })

export type AuditQuery = z.infer<typeof auditQuerySchema>
