import type { UserDto } from '../modules/auth/auth.repository.js'
import type { AdminDto } from '../modules/admin/admin.types.js'
import type { AuditContext } from '../modules/audit/audit.types.js'

declare global {
  namespace Express {
    interface Locals {
      user?: UserDto
      admin?: AdminDto
      requestId?: string
      audit?: AuditContext
    }
  }
}

export {}
