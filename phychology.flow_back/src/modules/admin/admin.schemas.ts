import { z } from 'zod'

export const resetAdminSchema = z.strictObject({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  password: z.string().min(15).max(128).refine(value => !value.includes('\u0000')),
})

export const createAdminSchema = resetAdminSchema.extend({
  displayName: z.string().trim().min(1).max(100).refine(value => !value.includes('\u0000')),
})

const positiveInteger = (fallback: string, maximum: number) => z.string().regex(/^[1-9][0-9]*$/)
  .default(fallback).transform(Number).pipe(z.number().int().min(1).max(maximum))

export const accountsQuerySchema = z.strictObject({
  page: positiveInteger('1', Number.MAX_SAFE_INTEGER),
  limit: positiveInteger('20', 100),
  search: z.string().trim().max(254).refine(value => !value.includes('\u0000')).default(''),
}).refine(value => Number.isSafeInteger((value.page - 1) * value.limit), { path: ['page'] })

export type AccountsQuery = z.infer<typeof accountsQuerySchema>
