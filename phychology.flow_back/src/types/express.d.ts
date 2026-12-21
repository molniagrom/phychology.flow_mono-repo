import type { UserDto } from '../modules/auth/auth.repository.js'
import type { AdminDto } from '../modules/admin/admin.types.js'

declare global {
  namespace Express {
    interface Locals {
      user?: UserDto
      admin?: AdminDto
    }
  }
}

export {}
