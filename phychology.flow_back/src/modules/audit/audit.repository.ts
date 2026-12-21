import { randomUUID } from 'node:crypto'
import type { PoolClient } from 'pg'

type AdminEvent = {
  action: 'ADMIN_CREATED' | 'ADMIN_PASSWORD_RESET'
  resourceId: string
}

export async function insertAuditEvent(client: PoolClient, event: AdminEvent): Promise<void> {
  await client.query(
    `INSERT INTO audit_logs (id, actor_type, action, resource_type, resource_id, outcome, request_id)
     VALUES ($1, 'SYSTEM', $2, 'ADMIN', $3, 'SUCCESS', $4)`,
    [randomUUID(), event.action, event.resourceId, randomUUID()],
  )
}
