import type { Pool } from 'pg'
import { hashPassword } from '../auth/password.js'
import { insertAuditEvent } from '../audit/audit.repository.js'
import { createAdminSchema, resetAdminSchema } from './admin.schemas.js'
import { insertAdmin, inTransaction, replaceAdminPassword } from './admin.repository.js'
import type { AdminDto } from './admin.types.js'

export function adminCommands(pool: Pool, audit = insertAuditEvent) {
  return {
    async createAdmin(input: unknown): Promise<AdminDto> {
      const { email, displayName, password } = createAdminSchema.parse(input)
      const hash = await hashPassword(password)
      return inTransaction(pool, async client => {
        const admin = await insertAdmin(client, email, displayName, hash)
        await audit(client, { action: 'ADMIN_CREATED', resourceId: admin.id })
        return admin
      })
    },

    async resetAdminPassword(input: unknown): Promise<void> {
      const { email, password } = resetAdminSchema.parse(input)
      const hash = await hashPassword(password)
      await inTransaction(pool, async client => {
        const id = await replaceAdminPassword(client, email, hash)
        await audit(client, { action: 'ADMIN_PASSWORD_RESET', resourceId: id })
      })
    },
  }
}
