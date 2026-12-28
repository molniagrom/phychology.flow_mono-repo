import { z } from 'zod'
import { ProtocolError } from './http.ts'

export const profile = z.object({ id: z.uuid(), displayName: z.string().min(1), email: z.email() })

export function decode<Schema extends z.ZodType>(schema: Schema, value: unknown): z.infer<Schema> {
  const parsed = schema.safeParse(value)
  if (!parsed.success) throw new ProtocolError()
  return parsed.data
}
