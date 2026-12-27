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

export const pagination = (defaultLimit: number) => ({
  page: positiveInteger('1', Number.MAX_SAFE_INTEGER),
  limit: positiveInteger(String(defaultLimit), 100),
})

export const hasSafeOffset = ({ page, limit }: { page: number; limit: number }) =>
  Number.isSafeInteger((page - 1) * limit)

export const accountsQuerySchema = z.strictObject({
  ...pagination(20),
  search: z.string().trim().max(254).refine(value => !value.includes('\u0000')).default(''),
}).refine(hasSafeOffset, { path: ['page'] })

export type AccountsQuery = z.infer<typeof accountsQuerySchema>
