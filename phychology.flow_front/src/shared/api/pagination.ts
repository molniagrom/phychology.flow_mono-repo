import { z } from 'zod'
import { ProtocolError, request } from './http.ts'
import { decode } from './validation.ts'

export async function getPage<Schema extends z.ZodType>(path: string, item: Schema, filters: Record<string, string | number | undefined>, signal: AbortSignal) {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== '') params.set(key, String(value))
  }
  const result = decode(z.object({
    items: z.array(item), page: z.int().positive(), limit: z.int().min(1).max(100), total: z.int().nonnegative(),
  }), await request(path + '?' + params, { signal }))
  if (result.page !== filters.page || result.limit !== filters.limit || result.items.length > result.limit) throw new ProtocolError()
  return result
}
