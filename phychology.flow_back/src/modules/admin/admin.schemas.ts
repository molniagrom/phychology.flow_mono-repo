import { z } from 'zod'

export const resetAdminSchema = z.strictObject({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  password: z.string().min(15).max(128).refine(value => !value.includes('\u0000')),
})

export const createAdminSchema = resetAdminSchema.extend({
  displayName: z.string().trim().min(1).max(100).refine(value => !value.includes('\u0000')),
})
