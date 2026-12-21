import { Pool } from 'pg'
import { ZodError } from 'zod'
import { promptAdmin } from './admin-prompt.js'
import { adminCommands } from '../src/modules/admin/admin.service.js'
import { AdminCommandError } from '../src/modules/admin/admin.types.js'

export async function runAdminCommand(operation: 'create' | 'reset') {
  let pool: Pool | undefined
  try {
    if (process.argv.length > 2) throw new AdminCommandError('Передавайте данные только через интерактивный ввод.')
    const connectionString = process.env.DATABASE_URL
    if (!connectionString) throw new AdminCommandError('Не задан DATABASE_URL. Проверьте .env.')
    const url = new URL(connectionString)
    if (!['postgres:', 'postgresql:'].includes(url.protocol)) throw new Error('Invalid database URL')
    pool = new Pool({ connectionString, connectionTimeoutMillis: 10_000 })
    const commands = adminCommands(pool)
    const { email, password, displayName } = await promptAdmin(operation === 'create')
    if (operation === 'create') {
      const admin = await commands.createAdmin({ email, password, displayName })
      console.log('Администратор создан. ID', admin.id)
    } else {
      await commands.resetAdminPassword({ email, password })
      console.log('Пароль изменён. Прежние сессии завершены.')
    }
  } catch (error) {
    process.exitCode = 1
    if (error instanceof AdminCommandError) console.error(error.message)
    else if (error instanceof ZodError) {
      console.error('Проверьте email, имя (1–100 символов) и пароль (15–128 символов).')
    } else console.error('Не удалось выполнить команду. Проверьте подключение к базе и миграции.')
  } finally {
    await pool?.end()
  }
}
