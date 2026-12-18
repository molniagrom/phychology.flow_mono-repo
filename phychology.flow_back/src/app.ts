import cookieParser from 'cookie-parser'
import express, { type ErrorRequestHandler, type RequestHandler } from 'express'
import { rateLimit } from 'express-rate-limit'
import { randomUUID } from 'node:crypto'
import { AuthError } from './modules/auth/auth.errors.js'
import { authRouter } from './modules/auth/auth.routes.js'
import { pool } from './db/pool.js'
import { docsRouter } from './docs.js'

export const app = express()
app.disable('x-powered-by')
app.use((_req, res, next) => {
  res.setHeader('X-Request-Id', randomUUID())
  next()
})

const authNoStore: RequestHandler = (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store')
  next()
}

const requireSameOrigin: RequestHandler = (req, _res, next) => {
  if (req.method === 'POST' && req.get('Origin') !== process.env.APP_ORIGIN) {
    next(new AuthError(403, 'ORIGIN_FORBIDDEN', 'Запрос отклонён'))
    return
  }
  next()
}

const rateLimitResponse: RequestHandler = (_req, res) => {
  res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'Слишком много попыток. Попробуйте позже' } })
}

const registerLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitResponse,
})
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitResponse,
})

const requireJson: RequestHandler = (req, _res, next) => {
  if (!req.is('application/json')) {
    next(new AuthError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Ожидается application/json'))
    return
  }
  next()
}

app.get('/api/v1/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1')
    res.json({ status: 'ok' })
  } catch {
    res.status(503).json({ status: 'unavailable' })
  }
})

app.use('/api/v1/auth', authNoStore)
app.use('/api/v1/auth', requireSameOrigin)
app.use('/api/v1/auth/register', registerLimiter, requireJson, express.json({ limit: '16kb' }))
app.use('/api/v1/auth/login', loginLimiter, requireJson, express.json({ limit: '16kb' }))
app.use('/api/v1/auth', cookieParser(), authRouter)
app.use('/api/docs', docsRouter)

app.use((_req, res) => {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Маршрут не найден' } })
})

const errorHandler: ErrorRequestHandler = (error: unknown, _req, res, next) => {
  if (res.headersSent) {
    next(error)
    return
  }

  if (error instanceof AuthError) {
    const details = error.fields ? { fields: error.fields } : {}
    res.status(error.status).json({ error: { code: error.code, message: error.message, ...details } })
    return
  }

  if (typeof error === 'object' && error !== null && 'type' in error) {
    const type = error.type
    if (type === 'entity.parse.failed') {
      res.status(400).json({ error: { code: 'INVALID_JSON', message: 'Некорректный JSON' } })
      return
    }
    if (type === 'entity.too.large') {
      res.status(413).json({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'Тело запроса слишком большое' } })
      return
    }
  }

  console.error('api_request_failed', res.getHeader('X-Request-Id'))
  res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Внутренняя ошибка сервера' } })
}

app.use(errorHandler)
