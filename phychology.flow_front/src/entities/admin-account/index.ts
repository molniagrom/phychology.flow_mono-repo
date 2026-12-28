import { z } from 'zod'
import { getPage } from '../../shared/api/pagination.ts'
import { profile } from '../../shared/api/validation.ts'

const account = profile.extend({ role: z.literal('PSYCHOLOGIST'), createdAt: z.iso.datetime() })
export function getAdminAccounts(page: number, search: string, signal: AbortSignal) {
  return getPage('/admin/accounts', account, { page, limit: 20, search }, signal)
}
