import { randomUUID } from 'node:crypto'
import { pool } from '../../db/pool.js'
import { AuthError, isPgError } from './auth.errors.js'

export type UserDto = {
  id: string
  displayName: string
  email: string
  role: 'PSYCHOLOGIST'
}

export type UserWithPassword = UserDto & { passwordHash: string }
export type SessionUser = Omit<UserDto, 'role'> & { role: string }

type PublicUserRow = {
  id: string
  displayName: string
  email: string
  role: string
}

type UserWithPasswordRow = PublicUserRow & { passwordHash: string }

export async function createPsychologist(
  input: { displayName: string; email: string },
  passwordHash: string,
): Promise<UserDto> {
  try {
    const result = await pool.query<PublicUserRow>(
      'INSERT INTO users (id, email_normalized, display_name, password_hash, role) ' +
        "VALUES ($1, $2, $3, $4, 'PSYCHOLOGIST') " +
        'RETURNING id, email_normalized AS email, display_name AS "displayName", role',
      [randomUUID(), input.email, input.displayName, passwordHash],
    )
    const user = result.rows[0]
    return { id: user.id, displayName: user.displayName, email: user.email, role: 'PSYCHOLOGIST' }
  } catch (error) {
    if (isPgError(error) && error.code === '23505' && error.constraint === 'users_email_normalized_key') {
      throw new AuthError(409, 'EMAIL_TAKEN', 'Этот email уже зарегистрирован')
    }
    throw error
  }
}

export async function findUserByEmail(email: string): Promise<UserWithPassword | null> {
  const result = await pool.query<UserWithPasswordRow>(
    'SELECT id, email_normalized AS email, display_name AS "displayName", role, password_hash AS "passwordHash" ' +
      'FROM users WHERE email_normalized = $1',
    [email],
  )
  const row = result.rows[0]
  if (!row) return null
  return {
    id: row.id,
    displayName: row.displayName,
    email: row.email,
    role: row.role as 'PSYCHOLOGIST',
    passwordHash: row.passwordHash,
  }
}

export async function replaceSession(
  userId: string,
  tokenHash: string,
  expiresAt: Date,
  previousTokenHash?: string,
): Promise<void> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    if (previousTokenHash) {
      await client.query(
        'UPDATE auth_sessions SET revoked_at = now() ' +
          'WHERE token_hash = $1 AND user_id = $2 AND revoked_at IS NULL',
        [previousTokenHash, userId],
      )
    }
    await client.query(
      'INSERT INTO auth_sessions (id, user_id, token_hash, expires_at) VALUES ($1, $2, $3, $4)',
      [randomUUID(), userId, tokenHash, expiresAt],
    )
    await client.query('COMMIT')
  } catch (error) {
    try {
      await client.query('ROLLBACK')
    } catch {
      // Preserve the original database error.
    }
    throw error
  } finally {
    client.release()
  }
}

export async function findUserBySession(tokenHash: string): Promise<SessionUser | null> {
  const result = await pool.query<PublicUserRow>(
    'SELECT u.id, u.display_name AS "displayName", u.email_normalized AS email, u.role ' +
      'FROM auth_sessions AS s JOIN users AS u ON u.id = s.user_id ' +
      'WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > now()',
    [tokenHash],
  )
  const row = result.rows[0]
  if (!row) return null
  return { id: row.id, displayName: row.displayName, email: row.email, role: row.role }
}

export async function revokeSession(tokenHash: string): Promise<void> {
  await pool.query(
    'UPDATE auth_sessions SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL',
    [tokenHash],
  )
}
