export type AdminDto = {
  id: string
  email: string
  displayName: string
  role: 'ADMIN'
}

export class AdminCommandError extends Error {}
