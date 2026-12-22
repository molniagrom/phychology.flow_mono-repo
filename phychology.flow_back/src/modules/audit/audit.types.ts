export const auditActions = [
  'PSYCHOLOGIST_REGISTER', 'PSYCHOLOGIST_LOGIN', 'PSYCHOLOGIST_LOGOUT', 'PSYCHOLOGIST_SESSION_CHECK',
  'ADMIN_CREATED', 'ADMIN_PASSWORD_RESET', 'ADMIN_LOGIN', 'ADMIN_LOGOUT', 'ADMIN_SESSION_CHECK',
  'ADMIN_ACCOUNTS_VIEW', 'ADMIN_AUDIT_VIEW', 'ACCESS_DENIED', 'RATE_LIMITED', 'API_ERROR',
] as const

export const auditErrorCodes = [
  'INVALID_JSON', 'INVALID_CREDENTIALS', 'UNAUTHENTICATED', 'ORIGIN_FORBIDDEN', 'FORBIDDEN',
  'EMAIL_TAKEN', 'PAYLOAD_TOO_LARGE', 'UNSUPPORTED_MEDIA_TYPE', 'VALIDATION_ERROR',
  'RATE_LIMITED', 'INTERNAL_ERROR', 'NOT_FOUND',
] as const

export type AuditAction = typeof auditActions[number]
export type AuditErrorCode = typeof auditErrorCodes[number]
export type AuditContext = {
  action: AuditAction
  actorType?: 'ADMIN' | 'PSYCHOLOGIST'
  actorId?: string
  resourceType?: 'ADMIN' | 'USER'
  resourceId?: string
  errorCode?: AuditErrorCode
}

export type HttpAuditEvent = {
  actorType: 'ADMIN' | 'PSYCHOLOGIST' | 'GUEST'
  actorId: string | null
  action: AuditAction
  resourceType: 'ADMIN' | 'USER' | null
  resourceId: string | null
  outcome: 'SUCCESS' | 'FAILURE' | 'DENIED'
  errorCode: AuditErrorCode | null
  httpStatus: number
  requestId: string
}
