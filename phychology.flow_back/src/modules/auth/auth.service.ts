import * as argon2 from 'argon2'
import { AuthError } from './auth.errors.js'
import { createPsychologist, findUserByEmail, replaceSession, type UserDto } from './auth.repository.js'
import { hashSessionToken, newSessionToken, SESSION_TTL_MS } from './session.js'

const passwordOptions = {
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const

const dummyPasswordHash = argon2.hash('not-a-real-account-password', passwordOptions)

export async function register(input: { displayName: string; email: string; password: string }): Promise<UserDto> {
  const passwordHash = await argon2.hash(input.password, passwordOptions)
  return createPsychologist(input, passwordHash)
}

export async function login(
  input: { email: string; password: string },
  previousTokenHash?: string,
): Promise<{ user: UserDto; token: string }> {
  const existingUser = await findUserByEmail(input.email)
  const storedHash = existingUser?.passwordHash ?? (await dummyPasswordHash)
  const valid = await argon2.verify(storedHash, input.password)
  if (!existingUser || !valid) {
    throw new AuthError(401, 'INVALID_CREDENTIALS', 'Неверный email или пароль')
  }

  const token = newSessionToken()
  await replaceSession(
    existingUser.id,
    hashSessionToken(token),
    new Date(Date.now() + SESSION_TTL_MS),
    previousTokenHash,
  )
  return {
    user: {
      id: existingUser.id,
      displayName: existingUser.displayName,
      email: existingUser.email,
      role: 'PSYCHOLOGIST',
    },
    token,
  }
}
