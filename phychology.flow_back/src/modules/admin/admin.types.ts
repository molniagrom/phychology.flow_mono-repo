export type AdminDto = {
  id: string
  email: string
  displayName: string
  role: 'ADMIN'
}

export type AdminWithPassword = AdminDto & { passwordHash: string }

export class AdminCommandError extends Error {}
