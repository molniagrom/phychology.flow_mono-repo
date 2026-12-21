import {randomUUID} from 'node:crypto'
import type {Pool, PoolClient} from 'pg'
import {AdminCommandError, type AdminDto} from './admin.types.js'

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
