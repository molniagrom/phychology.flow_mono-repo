import {randomUUID} from 'node:crypto'
import type {Pool, PoolClient} from 'pg'
import {AdminCommandError, type AdminDto, type AdminWithPassword} from './admin.types.js'
import { AuthError } from '../auth/auth.errors.js'

export async function inTransaction<T>(pool: Pool, run: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await pool.connect()
    let discard = false
    try {
        await client.query('BEGIN ISOLATION LEVEL READ COMMITTED')
        await client.query("SET LOCAL lock_timeout = '5s'")
        await client.query("SET LOCAL statement_timeout = '10s'")
        const result = await run(client)
        await client.query('COMMIT')
        return result
    } catch (error) {
        try {
            await client.query('ROLLBACK')
        } catch {
            discard = true
        }
        throw error
    } finally {
        client.release(discard)
    }
}

export async function insertAdmin(
    client: PoolClient, email: string, displayName: string, hash: string,
): Promise<AdminDto> {
    // Serialize the count and insert when two terminals compete for the last slot.
    await client.query('LOCK TABLE admin_accounts IN SHARE ROW EXCLUSIVE MODE')
    const {rows} = await client.query<{ total: number; duplicate: boolean }>(
        `SELECT count(*)::int AS total, count(*) FILTER (WHERE email_normalized = $1) > 0 AS duplicate
         FROM admin_accounts`, [email],
    )
    if (rows[0].duplicate) throw new AdminCommandError('Администратор с таким email уже существует.')
    if (rows[0].total >= 2) throw new AdminCommandError('Уже созданы два администратора.')

    const id = randomUUID()
    await client.query(
        'INSERT INTO admin_accounts (id, email_normalized, display_name, password_hash) VALUES ($1, $2, $3, $4)',
        [id, email, displayName, hash],
    )
    return {id, email, displayName, role: 'ADMIN'}
}

export async function replaceAdminPassword(client: PoolClient, email: string, hash: string): Promise<string> {
    const {rows} = await client.query<{ id: string }>(
        'SELECT id FROM admin_accounts WHERE email_normalized = $1 FOR UPDATE', [email],
    )
    if (!rows[0]) throw new AdminCommandError('Администратор с таким email не найден.')
    const {id} = rows[0]
    await client.query('UPDATE admin_accounts SET password_hash = $1 WHERE id = $2', [hash, id])
    await client.query(
        'UPDATE admin_sessions SET revoked_at = now() WHERE admin_id = $1 AND revoked_at IS NULL', [id],
    )
    return id
}

export function adminSessions(pool: Pool) {
    return {
        async createAdminSession(
            adminId: string, verifiedPasswordHash: string, tokenHash: string, previousTokenHash?: string,
        ): Promise<void> {
            await inTransaction(pool, async client => {
                const { rows } = await client.query<{ password_hash: string }>(
                    'SELECT password_hash FROM admin_accounts WHERE id = $1 FOR UPDATE', [adminId],
                )
                if (!rows[0] || rows[0].password_hash !== verifiedPasswordHash) {
                    throw new AuthError(401, 'INVALID_CREDENTIALS', 'Неверный email или пароль')
                }
                if (previousTokenHash) {
                    // Never revoke another account's session on a login to this account.
                    await client.query(
                        `UPDATE admin_sessions SET revoked_at = clock_timestamp()
                         WHERE token_hash = $1 AND admin_id = $2 AND revoked_at IS NULL`,
                        [previousTokenHash, adminId],
                    )
                }
                // Wall-clock time is taken after waiting for the account lock.
                await client.query(
                    `INSERT INTO admin_sessions
                       (id, admin_id, token_hash, created_at, last_activity_at, expires_at)
                     SELECT $1, $2, $3, t, t, t + interval '8 hours'
                     FROM (SELECT clock_timestamp() AS t) AS timestamp`,
                    [randomUUID(), adminId, tokenHash],
                )
            })
        },

        async findAdminBySession(tokenHash: string): Promise<AdminDto | null> {
            return inTransaction(pool, async client => {
                const { rows } = await client.query<AdminDto>(
                    `SELECT a.id, a.email_normalized AS email, a.display_name AS "displayName", 'ADMIN' AS role
                     FROM admin_sessions s JOIN admin_accounts a ON a.id = s.admin_id
                     WHERE s.token_hash = $1 AND s.revoked_at IS NULL
                       AND s.expires_at > clock_timestamp()
                       AND s.last_activity_at > clock_timestamp() - interval '15 minutes'`, [tokenHash],
                )
                return rows[0] ?? null
            })
        },

        async touchAdminSession(tokenHash: string): Promise<AdminDto | null> {
            return inTransaction(pool, async client => {
                const { rows } = await client.query<AdminDto>(
                    `WITH locked AS MATERIALIZED (
                       SELECT id, admin_id, revoked_at, expires_at, last_activity_at
                       FROM admin_sessions WHERE token_hash = $1 FOR UPDATE
                     ), active AS (
                       UPDATE admin_sessions s SET last_activity_at = clock_timestamp()
                       FROM locked WHERE s.id = locked.id AND locked.revoked_at IS NULL
                         AND locked.expires_at > clock_timestamp()
                         AND locked.last_activity_at > clock_timestamp() - interval '15 minutes'
                       RETURNING s.admin_id
                     )
                     SELECT a.id, a.email_normalized AS email, a.display_name AS "displayName", 'ADMIN' AS role
                     FROM active JOIN admin_accounts a ON a.id = active.admin_id`, [tokenHash],
                )
                return rows[0] ?? null
            })
        },

        async revokeAdminSession(tokenHash: string): Promise<void> {
            await inTransaction(pool, async client => {
                await client.query(
                    `UPDATE admin_sessions SET revoked_at = clock_timestamp()
                     WHERE token_hash = $1 AND revoked_at IS NULL`, [tokenHash],
                )
            })
        },
    }
}

export async function findAdminByEmail(pool: Pool, email: string): Promise<AdminWithPassword | null> {
    return inTransaction(pool, async client => {
        const { rows } = await client.query<AdminWithPassword>(
            `SELECT id, email_normalized AS email, display_name AS "displayName",
                    password_hash AS "passwordHash", 'ADMIN' AS role
             FROM admin_accounts WHERE email_normalized = $1`, [email],
        )
        return rows[0] ?? null
    })
}

export type AccountRow = {
  id: string; displayName: string; email: string; role: 'PSYCHOLOGIST'; createdAt: Date
}

export async function listAccounts(pool: Pool, search: string, limit: number, offset: number) {
  return inTransaction(pool, async client => {
    await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY')
    const where = "role = 'PSYCHOLOGIST' AND (strpos(lower(display_name), lower($1)) > 0 OR strpos(email_normalized, lower($1)) > 0)"
    const count = await client.query<{ total: number }>(
      'SELECT count(*)::int AS total FROM users WHERE ' + where, [search],
    )
    const result = await client.query<AccountRow>(
      'SELECT id, display_name AS "displayName", email_normalized AS email, role, created_at AS "createdAt" FROM users WHERE '
        + where + ' ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3',
      [search, limit, offset],
    )
    return { items: result.rows, total: count.rows[0].total }
  })
}
