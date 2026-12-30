import { z } from 'zod'

export const protocolIdSchema = z.uuid()
const title = z.string().trim().min(1).max(200).refine(value => !value.includes('\u0000'))
export const protocolInputSchema = z.strictObject({
  title,
  stageTitles: z.array(title).min(1).max(30),
})
export const appendProtocolInputSchema = protocolInputSchema.extend({
  expectedVersionId: protocolIdSchema,
})
export type ProtocolInput = z.input<typeof protocolInputSchema>

export const protocolPageSchema = z.strictObject({
  page: z.number().int().min(1).max(10_000),
  limit: z.number().int().min(1).max(50),
})
export type ProtocolPageInput = z.infer<typeof protocolPageSchema>
