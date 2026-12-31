import cookieParser from 'cookie-parser'
import express,{Router,type RequestHandler,type Response} from 'express'
import {rateLimit} from 'express-rate-limit'
import {z} from 'zod'
import {pool} from '../../db/pool.js'
import {requirePsychologist} from '../auth/auth.controller.js'
import {requireSameOrigin} from '../auth/request-origin.js'
import {AuthError} from '../auth/auth.errors.js'
import {CardError,canonicalToken,withClientCardTransaction,type ClientCardRepository} from './client-card.repository.js'

export type CardTransactionRunner=<T>(work:(repo:ClientCardRepository)=>Promise<T>)=>Promise<T>
const actualTransaction:CardTransactionRunner=work=>withClientCardTransaction(pool,work)
const uuid=z.uuid().transform(id=>id.toLowerCase())
const createSchema=z.strictObject({protocolVersionId:uuid,stageId:uuid,clientRequestId:uuid})
const expectedSchema=z.strictObject({expectedInvitationId:uuid})
const pageSchema=z.strictObject({page:z.number().int().min(1).max(10000),limit:z.number().int().min(1).max(50)})
const validation=()=>new AuthError(422,'VALIDATION_ERROR','Проверьте данные запроса')
const unavailable=()=>new AuthError(404,'NOT_FOUND','Приглашение недоступно')
function validated<T>(schema:{safeParse(value:unknown):{success:true;data:T}|{success:false}},value:unknown):T {
  const parsed=schema.safeParse(value)
  if(!parsed.success)throw validation()
  return parsed.data
}
function pageQuery(url:string){
  const at=url.indexOf('?'),values:Record<string,number>={page:1,limit:20},seen=new Set<string>()
  for(const [key,value] of new URLSearchParams(at<0?'':url.slice(at+1))){
    if(!['page','limit'].includes(key)||seen.has(key)||!(/^[1-9][0-9]*$/).test(value))throw validation()
    seen.add(key);values[key]=Number(value)
  }
  return validated(pageSchema,values)
}
const noStore:RequestHandler=(_req,res,next)=>{res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');next()}
const requireJson:RequestHandler=(req,_res,next)=>{
  if(!req.is('application/json')){next(new AuthError(415,'UNSUPPORTED_MEDIA_TYPE','Ожидается application/json'));return}
  next()
}
function owner(res:Response):string {
  if(res.locals.user?.role!=='PSYCHOLOGIST')throw new AuthError(401,'UNAUTHENTICATED','Необходим вход')
  return res.locals.user.id
}
const expectedActor:RequestHandler=(req,res,next)=>{
  if(req.get('X-Expected-Psychologist-Id')!==owner(res)) {
    next(new AuthError(409,'SESSION_CHANGED','Сессия изменилась. Обновите страницу'));return
  }
  next()
}
const limiterResponse:RequestHandler=(_req,res)=>{res.status(429).json({error:{code:'RATE_LIMITED',message:'Слишком много запросов. Попробуйте позже'}})}
async function operation<T>(run:CardTransactionRunner,work:(repo:ClientCardRepository)=>Promise<T>):Promise<T>{
  try{return await run(work)}catch(error){
    if(!(error instanceof CardError))throw error
    switch(error.code){
      case 'NOT_FOUND':throw new AuthError(404,'NOT_FOUND','Карточка или протокол не найдены')
      case 'CARD_ALREADY_CREATED':throw new AuthError(409,'CARD_ALREADY_CREATED','Карточка уже создана. Обновите список')
      case 'INVITATION_CHANGED':throw new AuthError(409,'INVITATION_CHANGED','Приглашение изменилось. Обновите карточку')
    }
  }
}
function scoped<T extends {authorizePsych:(token:unknown,owner:string)=>Promise<unknown>}>(run:<R>(work:(repo:T)=>Promise<R>)=>Promise<R>,token:unknown,owner:string){return <R>(work:(repo:T)=>Promise<R>)=>run(async repo=>{await repo.authorizePsych(token,owner);return work(repo)})}
export function createClientCardRouter(run:CardTransactionRunner=actualTransaction) {
  const router=Router()
  router.use(noStore,requireSameOrigin,cookieParser(),requirePsychologist,expectedActor)
  router.use(rateLimit({windowMs:60000,limit:20,standardHeaders:true,legacyHeaders:false,
    skip:req=>['GET','HEAD','OPTIONS'].includes(req.method),keyGenerator:(_req,res)=>'PSYCHOLOGIST:'+owner(res),handler:limiterResponse}))
  const json=express.json({limit:'16kb'})
  router.get('/',async(req,res)=>{res.json(await operation(scoped(run,req.cookies?.pf_session,owner(res)), repo =>repo.list(owner(res),pageQuery(req.originalUrl))))})
  router.get('/:cardId',async(req,res)=>{
    const id=validated(uuid,req.params.cardId)
    res.json({card:await operation(scoped(run,req.cookies?.pf_session,owner(res)), repo =>repo.get(owner(res),id))})
  })
  router.post('/',requireJson,json,async(req,res)=>{
    const input=validated(createSchema,req.body)
    res.status(201).json(await operation(scoped(run,req.cookies?.pf_session,owner(res)), repo =>repo.create(owner(res),input)))
  })
  router.post('/:cardId/invitations/revoke',requireJson,json,async(req,res)=>{
    const id=validated(uuid,req.params.cardId),body=validated(expectedSchema,req.body)
    res.json(await operation(scoped(run,req.cookies?.pf_session,owner(res)), repo =>repo.revoke(owner(res),id,body.expectedInvitationId)))
  })
  router.post('/:cardId/invitations/reissue',requireJson,json,async(req,res)=>{
    const id=validated(uuid,req.params.cardId),body=validated(expectedSchema,req.body)
    res.status(201).json(await operation(scoped(run,req.cookies?.pf_session,owner(res)), repo =>repo.reissue(owner(res),id,body.expectedInvitationId)))
  })
  return router
}
export function createInvitationPreviewRouter(run:CardTransactionRunner=actualTransaction) {
  const router=Router()
  router.use(noStore,rateLimit({windowMs:60000,limit:60,standardHeaders:true,legacyHeaders:false,handler:limiterResponse}))
  router.get('/preview',async(req,res)=>{
    const token=req.get('X-Invitation-Token')
    if(!canonicalToken(token)||!(await run(repo=>repo.preview(token))))throw unavailable()
    res.json({status:'AVAILABLE'})
  })
  return router
}