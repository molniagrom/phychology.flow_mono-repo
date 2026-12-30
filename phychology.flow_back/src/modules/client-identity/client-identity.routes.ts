import cookieParser from 'cookie-parser'
import express,{Router,type RequestHandler} from 'express'
import {rateLimit} from 'express-rate-limit'
import {z} from 'zod'
import {pool} from '../../db/pool.js'
import {AuthError} from '../auth/auth.errors.js'
import {requireSameOrigin} from '../auth/request-origin.js'
import {canonicalToken} from '../client-cards/client-card.repository.js'
import {canonicalRecovery,COOKIE_NAME,COOKIE_TTL,clientCookieOptions,withClientIdentityTransaction,type ClientIdentityRepository,type Failure} from './client-identity.repository.js'
export type ClientIdentityTransactionRunner=<T>(work:(repo:ClientIdentityRepository)=>Promise<T>)=>Promise<T|Failure>
const actual:ClientIdentityTransactionRunner=work=>withClientIdentityTransaction(pool,work)
const login=z.string().regex(/^CL-[0-9A-HJKMNP-TV-Z]{16}$/)
const code=z.string().regex(/^[0-9A-HJKMNP-TV-Z]{12}$/)
const password=z.string().min(15).max(128).refine(x=>Buffer.byteLength(x,'utf8')<=512&&!x.includes('\u0000'))
const pseudonym=z.string().trim().min(1).max(60).refine(x=>!/[\p{Cc}\p{Cf}]/u.test(x))
const setupToken=z.string().refine(canonicalToken)
const recoveryCode=z.string().refine(canonicalRecovery)
const prepare=z.strictObject({code})
const acceptNew=z.strictObject({code,setupToken,pseudonym,password})
const acceptExisting=z.strictObject({code,pseudonym})
const loginSchema=z.strictObject({login,password})
const recover=z.strictObject({login,recoveryCode,newPassword:password})
const rotate=z.strictObject({password,expectedCredentialVersion:z.number().int().positive().max(2147483647)})
const empty=z.strictObject({})
const json=express.json({limit:'16kb'})
const noStore:RequestHandler=(_req,res,next)=>{res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');next()}
const requireJson:RequestHandler=(req,_res,next)=>{
  if(!req.is('application/json')){next(new AuthError(415,'UNSUPPORTED_MEDIA_TYPE','Ожидается application/json'));return}
  next()
}
function parse<T>(schema:{safeParse(value:unknown):{success:true;data:T}|{success:false}},value:unknown):T {
  const r=schema.safeParse(value)
  if(!r.success)throw new AuthError(422,'VALIDATION_ERROR','Проверьте данные запроса')
  return r.data
}
function unpack<T>(value:T|Failure):T {
  if(value&&typeof value==='object'&&'failure' in value){
    const failure=(value as Failure).failure
    switch(failure){
      case 'INVITATION_UNAVAILABLE':throw new AuthError(404,failure,'Приглашение недоступно')
      case 'INVALID_CREDENTIALS':throw new AuthError(401,failure,'Неверные данные для входа')
      case 'UNAUTHENTICATED':throw new AuthError(401,failure,'Необходимо войти')
      case 'SESSION_CHANGED':throw new AuthError(409,failure,'Сессия изменилась. Обновите страницу')
      case 'CREDENTIALS_CHANGED':throw new AuthError(409,failure,'Данные доступа изменились. Войдите заново')
      case 'RATE_LIMITED':throw new AuthError(429,failure,'Слишком много попыток. Попробуйте позже')
    }
  }
  return value as T
}
function expected(value:unknown){
  const r=z.uuid().safeParse(value)
  // Missing/malformed expected identity must not authorize a write.
  if(!r.success)throw new AuthError(409,'SESSION_CHANGED','Сессия изменилась. Обновите страницу')
  return r.data.toLowerCase()
}
function invitationToken(value:unknown){
  if(!canonicalToken(value))throw new AuthError(404,'INVITATION_UNAVAILABLE','Приглашение недоступно')
  return value
}
const rateResponse:RequestHandler=(_req,res)=>{res.status(429).json({error:{code:'RATE_LIMITED',message:'Слишком много попыток. Попробуйте позже'}})}
export function createClientIdentityRouter(run:ClientIdentityTransactionRunner=actual){
  const router=Router()
  router.use(noStore,requireSameOrigin,cookieParser())
  router.use(rateLimit({windowMs:60000,limit:30,standardHeaders:true,legacyHeaders:false,
    skip:req=>['GET','HEAD','OPTIONS'].includes(req.method),handler:rateResponse}))
  router.post('/invitations/prepare',requireJson,json,async(req,res)=>{
    const token=invitationToken(req.get('X-Invitation-Token')),input=parse(prepare,req.body)
    const result=unpack(await run(repo=>repo.prepare(token,input.code)))
    res.status(201).json(result)
  })
  router.post('/invitations/accept-new',requireJson,json,async(req,res)=>{
    const token=invitationToken(req.get('X-Invitation-Token')),input=parse(acceptNew,req.body)
    const result=unpack<Exclude<Awaited<ReturnType<ClientIdentityRepository['acceptNew']>>,Failure>>(await run(repo=>repo.acceptNew(token,input)))
    res.cookie(COOKIE_NAME,result.token,{...clientCookieOptions,maxAge:COOKIE_TTL})
    res.status(201).json(result.data)
  })
  router.post('/invitations/accept-existing',requireJson,json,async(req,res)=>{
    const token=invitationToken(req.get('X-Invitation-Token')),input=parse(acceptExisting,req.body)
    const actor=expected(req.get('X-Expected-Client-Id'))
    const result=unpack(await run(repo=>repo.acceptExisting(token,input.code,input.pseudonym,req.cookies?.[COOKIE_NAME],actor)))
    res.status(201).json(result)
  })
  router.post('/auth/login',requireJson,json,async(req,res)=>{
    const input=parse(loginSchema,req.body)
    const result=unpack<Exclude<Awaited<ReturnType<ClientIdentityRepository['login']>>,Failure>>(await run(repo=>repo.login(input.login,input.password,req.cookies?.[COOKIE_NAME])))
    res.cookie(COOKIE_NAME,result.token,{...clientCookieOptions,maxAge:COOKIE_TTL})
    res.json(result.data)
  })
  router.get('/auth/me',async(req,res)=>{
    res.json(unpack(await run(repo=>repo.me(req.cookies?.[COOKIE_NAME]))))
  })
  router.post('/auth/logout',requireJson,json,async(req,res)=>{
    parse(empty,req.body)
    const actor=expected(req.get('X-Expected-Client-Id'))
    unpack(await run(repo=>repo.logout(req.cookies?.[COOKIE_NAME],actor)))
    // Server-side revocation prevents a delayed response from erasing a newer account cookie.
    res.status(204).end()
  })
  router.post('/auth/recover',requireJson,json,async(req,res)=>{
    const input=parse(recover,req.body)
    const result=unpack(await run(repo=>repo.recover(input.login,input.recoveryCode,input.newPassword)))
    res.json(result) // Recovery invalidates the recovered account's sessions, not an unrelated ambient account.
  })
  router.post('/auth/recovery/rotate',requireJson,json,async(req,res)=>{
    const input=parse(rotate,req.body),actor=expected(req.get('X-Expected-Client-Id'))
    const result=unpack(await run(repo=>repo.rotate(req.cookies?.[COOKIE_NAME],actor,input.password,input.expectedCredentialVersion)))
    res.json(result) // All sessions of this account are revoked in PostgreSQL.
  })
  return router
}