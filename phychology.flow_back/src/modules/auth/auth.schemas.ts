import { z } from 'zod'

const email = z.string().trim().toLowerCase().max(254).pipe(z.email())

export const registerSchema = z.strictObject({
  displayName: z.string().trim().min(1).max(100),
  email,
  password: z.string().min(15).max(128),
})

export const loginSchema = z.strictObject({
  email,
  password: z.string().min(1).max(128),
})

export type RegisterInput = z.infer<typeof registerSchema>
export type LoginInput = z.infer<typeof loginSchema>
