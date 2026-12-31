import cookieParser from 'cookie-parser'
import express, { Router, type Response, type RequestHandler } from 'express'
import { pool } from '../../db/pool.js'
import { requirePsychologist } from '../auth/auth.controller.js'
import { AuthError } from '../auth/auth.errors.js'
import { requireSameOrigin } from '../auth/request-origin.js'
import {
  ProtocolError,
  withProtocolTransaction,
  type ProtocolActor,
  type ProtocolRepository,
} from './protocol.repository.js'
import { appendProtocolInputSchema, protocolIdSchema, protocolInputSchema, protocolPageSchema } from './protocol.schemas.js'

/** No HTTP control can change this executor. Production uses a real committed PostgreSQL transaction. */
export type ProtocolTransactionRunner = <T>(run: (repo: ProtocolRepository) => Promise<T>) => Promise<T>
const defaultTransaction: ProtocolTransactionRunner = run => withProtocolTransaction(pool, run)

const noStore: RequestHandler = (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store')
  next()
}
const requireJson: RequestHandler = (req, _res, next) => {
  if (!req.is('application/json')) {
    next(new AuthError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Ожидается application/json'))
    return
  }
  next()
}

const requireExpectedPsychologist: RequestHandler = (req, res, next) => {
  const expected = protocolIdSchema.safeParse(req.get('X-Expected-Psychologist-Id'))
  // This is only a stale-session precondition; authorization always comes from the real cookie.
  if (!expected.success || expected.data !== res.locals.user?.id) {
    next(new AuthError(409, 'SESSION_CHANGED', 'Сессия изменилась. Обновите кабинет'))
    return
  }
  next()
}

function validationError(): AuthError {
  return new AuthError(422, 'VALIDATION_ERROR', 'Проверьте поля запроса')
}

function pageQuery(originalUrl: string) {
  const index = originalUrl.indexOf('?')
  const values: Record<string, number> = { page: 1, limit: 20 }
  const seen = new Set<string>()
  for (const [key, value] of new URLSearchParams(index < 0 ? '' : originalUrl.slice(index + 1))) {
    if ((key !== 'page' && key !== 'limit') || seen.has(key) || !/^[1-9][0-9]*$/.test(value)) {
      throw validationError()
    }
    seen.add(key)
    values[key] = Number(value)
  }
  const parsed = protocolPageSchema.safeParse(values)
  if (!parsed.success) throw validationError()
  return parsed.data
}

function actorOf(res: Response): ProtocolActor {
  if (!res.locals.user || res.locals.user.role !== 'PSYCHOLOGIST') {
    throw new AuthError(401, 'UNAUTHENTICATED', 'Необходимо войти')
  }
  return { role: 'PSYCHOLOGIST', id: res.locals.user.id }
}

async function protocolOperation<T>(run: ProtocolTransactionRunner, work: (repo: ProtocolRepository) => Promise<T>): Promise<T> {
  try {
    return await run(work)
  } catch (error) {
    if (!(error instanceof ProtocolError)) throw error
    switch (error.code) {
      case 'FORBIDDEN': throw new AuthError(403, 'FORBIDDEN', 'Доступ запрещён')
      case 'NOT_FOUND': throw new AuthError(404, 'NOT_FOUND', 'Протокол не найден')
      case 'INVALID_INPUT': throw validationError()
      case 'VERSION_CONFLICT': throw new AuthError(409, 'VERSION_CONFLICT', 'Протокол уже обновлён. Загрузите текущую версию')
    }
  }
}

function scoped<T extends {authorizePsych:(token:unknown,owner:string)=>Promise<unknown>}>(run:<R>(work:(repo:T)=>Promise<R>)=>Promise<R>,token:unknown,owner:string){return <R>(work:(repo:T)=>Promise<R>)=>run(async repo=>{await repo.authorizePsych(token,owner);return work(repo)})}
export function createProtocolRouter(run: ProtocolTransactionRunner = defaultTransaction) {
  const router = Router()
  // Guard all operations, including paths that ultimately do not match a handler.
  router.use(noStore, requireSameOrigin, cookieParser(), requirePsychologist, requireExpectedPsychologist)

  router.get('/', async (req, res) => {
    const page = pageQuery(req.originalUrl)
    const actor = actorOf(res)
    res.status(200).json(await protocolOperation(scoped(run,req.cookies?.pf_session,actorOf(res).id), repo => repo.listAccessiblePublishedPage(actor, page)))
  })

  router.get('/versions/:versionId', async (req, res) => {
    const parsed = protocolIdSchema.safeParse(req.params.versionId)
    if (!parsed.success) throw validationError()
    const actor = actorOf(res)
    const protocol = await protocolOperation(scoped(run,req.cookies?.pf_session,actorOf(res).id), repo => repo.getAccessibleVersion(actor, parsed.data))
    if (!protocol) throw new AuthError(404, 'NOT_FOUND', 'Протокол не найден')
    res.status(200).json({ protocol })
  })

  router.post('/', requireJson, express.json({ limit: '64kb' }), async (req, res) => {
    const parsed = protocolInputSchema.safeParse(req.body)
    if (!parsed.success) throw validationError()
    const actor = actorOf(res)
    const protocol = await protocolOperation(scoped(run,req.cookies?.pf_session,actorOf(res).id), repo => repo.createPublishedProtocol(actor, parsed.data))
    res.status(201).json({ protocol })
  })

  router.post('/:templateId/versions', requireJson, express.json({ limit: '64kb' }), async (req, res) => {
    const template = protocolIdSchema.safeParse(req.params.templateId)
    const parsed = appendProtocolInputSchema.safeParse(req.body)
    if (!template.success || !parsed.success) throw validationError()
    const actor = actorOf(res)
    const { expectedVersionId, title, stageTitles } = parsed.data
    const protocol = await protocolOperation(scoped(run,req.cookies?.pf_session,actorOf(res).id), repo =>
      repo.publishNextVersion(actor, template.data, { title, stageTitles }, expectedVersionId))
    res.status(201).json({ protocol })
  })
  return router
}
