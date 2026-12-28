import { z } from 'zod'
import { ProtocolError, request } from './http.ts'

export const profile = z.object({ id: z.uuid(), displayName: z.string().min(1), email: z.email() })

export function decode<T>(schema: z.ZodType<T>, value: unknown) {
  const parsed = schema.safeParse(value)
  if (!parsed.success) throw new ProtocolError()
  return parsed.data
}

export async function getPage<T>(path: string, item: z.ZodType<T>, filters: Record<string, string | number | undefined>, signal: AbortSignal) {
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
