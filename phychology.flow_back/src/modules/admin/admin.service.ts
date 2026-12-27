import type { Pool } from 'pg'
import * as argon2 from 'argon2'
import { AuthError } from '../auth/auth.errors.js'
import type { LoginInput } from '../auth/auth.schemas.js'
import { hashSessionToken, newSessionToken } from '../auth/session.js'
import { hashPassword } from '../auth/password.js'
import { insertAuditEvent } from '../audit/audit.repository.js'
import { createAdminSchema, resetAdminSchema } from './admin.schemas.js'
import { listAccounts as listAccountRows, adminSessions, findAdminByEmail, insertAdmin, inTransaction, replaceAdminPassword } from './admin.repository.js'
import type { AdminDto } from './admin.types.js'

let dummyPasswordHash: Promise<string> | undefined

export function adminAuth(pool: Pool) {
  const sessions = adminSessions(pool)
  return {
    async login(input: LoginInput, previousTokenHash?: string): Promise<{ admin: AdminDto; token: string }> {
      const existing = await findAdminByEmail(pool, input.email)
      const storedHash = existing?.passwordHash ?? await (dummyPasswordHash ??= hashPassword('not-a-real-admin-password'))
      const valid = await argon2.verify(storedHash, input.password)
      if (!existing || !valid) throw new AuthError(401, 'INVALID_CREDENTIALS', 'Неверный email или пароль')
      const token = newSessionToken()
      await sessions.createAdminSession(existing.id, existing.passwordHash, hashSessionToken(token), previousTokenHash)
      return {
        admin: { id: existing.id, email: existing.email, displayName: existing.displayName, role: 'ADMIN' },
        token,
      }
    },
  }
}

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

export async function listAccounts(pool: Pool, query: import('./admin.schemas.js').AccountsQuery) {
  const result = await listAccountRows(pool, query.search, query.limit, (query.page - 1) * query.limit)
  return {
    items: result.items.map(row => ({
      id: row.id, displayName: row.displayName, email: row.email,
      role: row.role, createdAt: row.createdAt.toISOString(),
    })),
    page: query.page, limit: query.limit, total: result.total,
  }
}
