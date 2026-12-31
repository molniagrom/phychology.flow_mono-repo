import {validatePsychLockConfiguration} from './modules/auth/psych-lock.service.js'
import { app } from './app.js'
import { pool } from './db/pool.js'

const port = Number(process.env.PORT ?? 3000)
const origin = process.env.APP_ORIGIN
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT')
if (!origin || new URL(origin).origin !== origin) {
  throw new Error('APP_ORIGIN must be an exact origin without a trailing slash')
}
if (!['development', 'test', 'production'].includes(process.env.NODE_ENV ?? '')) {
  throw new Error('Set NODE_ENV explicitly')
}

try {
  validatePsychLockConfiguration()
  await pool.query('SELECT user_id,auto_lock_mode FROM psychologist_settings LIMIT 0')
  await pool.query('SELECT last_activity_at,locked_at,lock_generation,family_id FROM auth_sessions LIMIT 0')
  app.listen(port, () => console.info('API started'))
} catch {
  console.error('API failed to start')
  await pool.end()
  process.exitCode = 1
}
