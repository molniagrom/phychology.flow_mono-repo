import {createPsychLockRouter,createPsychSettingsRouter} from './modules/auth/psych-lock.routes.js'
import cookieParser from 'cookie-parser'
import express, { type ErrorRequestHandler, type RequestHandler } from 'express'
import { rateLimit } from 'express-rate-limit'
import { randomUUID } from 'node:crypto'
import { AuthError } from './modules/auth/auth.errors.js'
import { requireSameOrigin } from './modules/auth/request-origin.js'
import { authRouter } from './modules/auth/auth.routes.js'
import { adminRouter } from './modules/admin/admin.routes.js'
import { pool } from './db/pool.js'
import { docsRouter } from './docs.js'
import { createAuditMiddleware, setAuditError } from './modules/audit/audit.middleware.js'
import { createProtocolRouter, type ProtocolTransactionRunner } from './modules/protocols/protocol.routes.js'

import { createTestTemplateRouter, createExternalTestLinkRouter, type CatalogTransactionRunner } from './modules/test-templates/test-template.routes.js'

import { createClientCardRouter, createInvitationPreviewRouter, type CardTransactionRunner } from './modules/client-cards/client-card.routes.js'

import { createClientIdentityRouter, type ClientIdentityTransactionRunner } from './modules/client-identity/client-identity.routes.js'

import { createPsychAssignmentRouter,createClientAssignmentRouter,type AssignmentTransactionRunner } from './modules/test-assignments/assignment.routes.js'

import {createClientAttemptRouter,createPsychAttemptRouter,type AttemptTransactionRunner} from './modules/test-attempts/attempt.routes.js'

import {createPsychHistoryRouter,createClientHistoryRouter,type HistoryTransactionRunner} from './modules/test-history/history.routes.js'

import {createExternalMethodRouter,createPsychExternalResultRouter,createClientExternalResultRouter,type ExternalTransactionRunner} from './modules/external-results/external.routes.js'

import {createClientIntakeRouter,createPsychIntakeRouter,type IntakeTransactionRunner} from './modules/intake/intake.routes.js'
import {createAdminExternalCatalogRouter,createPsychExternalCatalogRouter,createSavedTestsRouter,type ExternalCatalogRunner} from './modules/external-test-catalog/catalog.routes.js'
import {createDashboardRouter,type DashboardTransactionRunner} from './modules/dashboard/dashboard.routes.js'
import {createStageTransitionRouter,createStageRecommendationRouter,type StageTransitionRunner} from './modules/client-cards/stage-transition.routes.js'

export function createApp(runProtocolTransaction?: ProtocolTransactionRunner, runCatalogTransaction?: CatalogTransactionRunner, runCardTransaction?: CardTransactionRunner, runClientIdentityTransaction?: ClientIdentityTransactionRunner, runAssignmentTransaction?: AssignmentTransactionRunner, runAttemptTransaction?: AttemptTransactionRunner, runHistoryTransaction?: HistoryTransactionRunner, runExternalTransaction?: ExternalTransactionRunner, runDashboardTransaction?: DashboardTransactionRunner, runStageTransitionTransaction?: StageTransitionRunner,runIntakeTransaction?: IntakeTransactionRunner,runExternalCatalogTransaction?: ExternalCatalogRunner) {
  const app = express()
  app.disable('x-powered-by')
  app.use((_req, res, next) => {
    res.locals.requestId = randomUUID()
    res.setHeader('X-Request-Id', res.locals.requestId)
    next()
  })
  app.use(createAuditMiddleware())

  const authNoStore: RequestHandler = (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store')
    next()
  }

  const rateLimitResponse: RequestHandler = (_req, res) => {
    setAuditError(res, 'RATE_LIMITED')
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

  const adminLoginLimiter = rateLimit({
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
  app.post('/api/v1/auth/register', registerLimiter, requireJson, express.json({ limit: '16kb' }))
  app.post('/api/v1/auth/login', loginLimiter, requireJson, express.json({ limit: '16kb' }))
  app.use('/api/v1/auth',createPsychLockRouter())
  app.use('/api/v1/auth', cookieParser(), authRouter)
  app.use('/api/v1/psychologist/settings',createPsychSettingsRouter())
  app.use('/api/v1/admin/external-test-catalog',createAdminExternalCatalogRouter(runExternalCatalogTransaction))
  app.use('/api/v1/psychologist/external-test-catalog',createPsychExternalCatalogRouter(runExternalCatalogTransaction))
  app.use('/api/v1/psychologist/saved-tests',createSavedTestsRouter(runExternalCatalogTransaction))
  app.use('/api/v1/admin/test-templates', createTestTemplateRouter('ADMIN', runCatalogTransaction))
  app.use('/api/v1/psychologist/test-templates', createTestTemplateRouter('PSYCHOLOGIST', runCatalogTransaction))
  app.use('/api/v1/psychologist/external-test-links', createExternalTestLinkRouter(runCatalogTransaction))
  app.use('/api/v1/admin', authNoStore, requireSameOrigin)
  app.post('/api/v1/admin/auth/login', adminLoginLimiter, requireJson, express.json({ limit: '16kb' }))
  app.use('/api/v1/admin', cookieParser(), adminRouter)
  app.use('/api/v1/psychologist/dashboard',createDashboardRouter(runDashboardTransaction))
  app.use('/api/v1/psychologist/protocols/versions/:protocolVersionId/stages/:stageId/recommendations',createStageRecommendationRouter(runStageTransitionTransaction))
  app.use('/api/v1/psychologist/protocols', createProtocolRouter(runProtocolTransaction))
  app.use('/api/v1/psychologist/client-cards/:cardId/intake',createPsychIntakeRouter(runIntakeTransaction))
  app.use('/api/v1/client/memberships/:membershipId/intake',createClientIntakeRouter(runIntakeTransaction))
  app.use('/api/v1/psychologist/client-cards/:cardId/stage-transition',createStageTransitionRouter(runStageTransitionTransaction))
  app.use('/api/v1/psychologist/client-cards/:cardId/assignments/:assignmentId/occurrences/:occurrenceId/attempt',createPsychAttemptRouter(runAttemptTransaction))
  app.use('/api/v1/client/memberships/:membershipId/assignments/:assignmentId/occurrences/:occurrenceId/attempt',createClientAttemptRouter(runAttemptTransaction))
  app.use('/api/v1/psychologist/client-cards/:cardId/assignments/:assignmentId/attempt',createPsychAttemptRouter(runAttemptTransaction))
  app.use('/api/v1/client/memberships/:membershipId/assignments/:assignmentId/attempt',createClientAttemptRouter(runAttemptTransaction))
  app.use('/api/v1/psychologist/client-cards/:cardId/results',createPsychHistoryRouter(runHistoryTransaction))
  app.use('/api/v1/client/memberships/:membershipId/results',createClientHistoryRouter(runHistoryTransaction))
  app.use('/api/v1/psychologist/external-methods',createExternalMethodRouter(runExternalTransaction))
  app.use('/api/v1/psychologist/client-cards/:cardId/assignments/:assignmentId/external-result',createPsychExternalResultRouter(runExternalTransaction))
  app.use('/api/v1/client/memberships/:membershipId/assignments/:assignmentId/external-result',createClientExternalResultRouter(runExternalTransaction))
  app.use('/api/v1/psychologist/client-cards/:cardId/assignments',createPsychAssignmentRouter(runAssignmentTransaction))
  app.use('/api/v1/client/memberships/:membershipId/assignments',createClientAssignmentRouter(runAssignmentTransaction))
  app.use('/api/v1/psychologist/client-cards', createClientCardRouter(runCardTransaction))
  app.use('/api/v1/client-invitations', createInvitationPreviewRouter(runCardTransaction))
  app.use('/api/v1/client', createClientIdentityRouter(runClientIdentityTransaction))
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
      setAuditError(res, error.code)
      const details = error.fields ? { fields: error.fields } : {}
      res.status(error.status).json({ error: { code: error.code, message: error.message, ...details } })
      return
    }

    if (typeof error === 'object' && error !== null && 'type' in error) {
      const type = error.type
      if (type === 'charset.unsupported' || type === 'encoding.unsupported') {
        setAuditError(res, 'UNSUPPORTED_MEDIA_TYPE')
        res.status(415).json({ error: { code: 'UNSUPPORTED_MEDIA_TYPE', message: 'Неподдерживаемая кодировка запроса' } })
        return
      }
      if (type === 'entity.parse.failed') {
        setAuditError(res, 'INVALID_JSON')
        res.status(400).json({ error: { code: 'INVALID_JSON', message: 'Некорректный JSON' } })
        return
      }
      if (type === 'entity.too.large') {
        setAuditError(res, 'PAYLOAD_TOO_LARGE')
        res.status(413).json({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'Тело запроса слишком большое' } })
        return
      }
    }

    setAuditError(res, 'INTERNAL_ERROR')
    console.error('api_request_failed', res.getHeader('X-Request-Id'))
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Внутренняя ошибка сервера' } })
  }

  app.use(errorHandler)
  return app
}

export const app = createApp()
