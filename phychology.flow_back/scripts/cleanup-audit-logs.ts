import { Pool } from 'pg'
import { inTransaction } from '../src/modules/admin/admin.repository.js'
import { deleteExpiredAuditLogs } from '../src/modules/audit/audit.repository.js'
import { auditCleanupConfig } from './audit-cleanup-config.js'

let pool: Pool | undefined
try {
  if (process.argv.length !== 2) throw new Error('Unexpected arguments')
  const target = auditCleanupConfig(process.env.NODE_ENV, process.env.DATABASE_URL)
  pool = new Pool({ connectionString: target.connectionString, connectionTimeoutMillis: 10_000 })
  const count = await inTransaction(pool, async client => {
    const { rows } = await client.query<{ database: string; username: string }>(
      'SELECT current_database() AS database, current_user AS username',
    )
    if (rows[0]?.database !== target.database || rows[0]?.username !== target.username) {
      throw new Error('Unexpected effective cleanup target')
    }
    return deleteExpiredAuditLogs(client)
  })
  console.log('Удалено записей журнала старше 90 дней:', count)
} catch {
  process.exitCode = 1
  console.error('Очистка не выполнена. Проверьте окружение, подключение к учебной базе и миграции.')
} finally {
  await pool?.end()
}
