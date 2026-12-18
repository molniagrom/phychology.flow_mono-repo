import type { UserDto } from '../modules/auth/auth.repository.js'

declare global {
  namespace Express {
    interface Locals {
      user?: UserDto
    }
  }
}

export {}
