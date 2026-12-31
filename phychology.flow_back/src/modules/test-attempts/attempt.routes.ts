import cookieParser from 'cookie-parser'
import express,{Router,type RequestHandler,type Response} from 'express'
import {rateLimit} from 'express-rate-limit'
import {pool} from '../../db/pool.js'
import {requirePsychologist} from '../auth/auth.controller.js'
import {AuthError} from '../auth/auth.errors.js'
import {requireSameOrigin} from '../auth/request-origin.js'
import {COOKIE_NAME} from '../client-identity/client-identity.repository.js'
import {attemptId,attemptStart,attemptSave,attemptSubmit} from './attempt.schemas.js'
import {releaseInput} from './result.schemas.js'
import {AttemptError,withAttemptTransaction,type AttemptService} from './attempt.service.js'

export type AttemptTransactionRunner=<T>(work:(service:AttemptService)=>Promise<T>)=>Promise<T>
const actual:AttemptTransactionRunner=work=>withAttemptTransaction(pool,work)
const noStore:RequestHandler=(_req,res,next)=>{res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');next()}
const invalid=()=>new AuthError(422,'VALIDATION_ERROR','Проверьте данные запроса')
const requireJson:RequestHandler=(req,_res,next)=>{if(!req.is('application/json')){next(new AuthError(415,'UNSUPPORTED_MEDIA_TYPE','Ожидается application/json'));return}next()}
const json=express.json({limit:'256kb'})
// express.json turns empty input (including a decoded BOM alone) into {}.
// Require explicit UTF-8 object delimiters before parsing this irreversible action.
const releaseJson=express.json({limit:'1kb',verify(_req,_res,buffer,encoding){
  if(encoding!=='utf-8'||!buffer.toString('utf8').trim().startsWith('{'))throw invalid()
}})
function parse<T>(schema:{safeParse(value:unknown):{success:true;data:T}|{success:false}},value:unknown):T{
  const r=schema.safeParse(value);if(!r.success)throw invalid();return r.data
}
function noQuery(url:string){if(url.includes('?'))throw invalid()}
function owner(res:Response){if(res.locals.user?.role!=='PSYCHOLOGIST')throw new AuthError(401,'UNAUTHENTICATED','Необходимо войти');return res.locals.user.id}
const expectedPsych:RequestHandler=(req,res,next)=>{
  const expected=attemptId.safeParse(req.get('X-Expected-Psychologist-Id'))
  if(!expected.success||expected.data!==owner(res)){next(new AuthError(409,'SESSION_CHANGED','Сессия изменилась. Обновите страницу'));return}
  next()
}
function expectedClient(value:unknown){const r=attemptId.safeParse(value);return r.success?r.data:undefined}
async function operation<T>(run:AttemptTransactionRunner,work:(service:AttemptService)=>Promise<T>):Promise<T>{
  try{return await run(work)}catch(error){
    if(!(error instanceof AttemptError))throw error
    switch(error.code){
      case 'NOT_FOUND':throw new AuthError(404,'NOT_FOUND','Прохождение недоступно')
      case 'VALIDATION_ERROR':throw invalid()
      case 'UNAUTHENTICATED':throw new AuthError(401,'UNAUTHENTICATED','Необходимо войти')
      case 'SESSION_CHANGED':throw new AuthError(409,'SESSION_CHANGED','Сессия изменилась. Обновите страницу')
      case 'OCCURRENCE_PAUSED':throw new AuthError(409,'OCCURRENCE_PAUSED','Психолог уточняет расписание')
      case 'OCCURRENCE_NOT_CURRENT':throw new AuthError(409,'OCCURRENCE_NOT_CURRENT','Прохождение не является текущим')
      case 'ASSIGNMENT_FINISHED':throw new AuthError(409,'ASSIGNMENT_FINISHED','Assignment finished')
      case 'ASSIGNMENT_NOT_OPEN':throw new AuthError(409,'ASSIGNMENT_NOT_OPEN','Назначение ещё недоступно')
      case 'ATTEMPT_CONFLICT':throw new AuthError(409,'ATTEMPT_CONFLICT','Прохождение уже изменилось. Обновите данные')
      case 'ATTEMPT_INCOMPLETE':throw new AuthError(422,'ATTEMPT_INCOMPLETE','Ответьте на обязательные вопросы',error.fields)
    }
  }
}
type ClientParams={membershipId:string;assignmentId:string;occurrenceId?:string}
function clientContext(req:express.Request<ClientParams>){
  noQuery(req.originalUrl)
  return {membership:parse(attemptId,req.params.membershipId),assignment:parse(attemptId,req.params.assignmentId),
    token:req.cookies?.[COOKIE_NAME] as unknown,expected:expectedClient(req.get('X-Expected-Client-Id')),occurrence:req.params.occurrenceId===undefined?undefined:parse(attemptId,req.params.occurrenceId)}
}
export function createClientAttemptRouter(run:AttemptTransactionRunner=actual){
  const router=Router({mergeParams:true})
  router.use(noStore,requireSameOrigin,cookieParser())
  // Local IP write budget; never use untrusted expected actor headers as a rate key.
  router.use(rateLimit({windowMs:60000,limit:90,standardHeaders:true,legacyHeaders:false,
    skip:req=>['GET','HEAD','OPTIONS'].includes(req.method),handler:(_req,res)=>{res.status(429).json({error:{code:'RATE_LIMITED',message:'Слишком много запросов. Попробуйте позже'}})}}))
  router.get<ClientParams>('/',async(req,res)=>{
    const c=clientContext(req)
    res.json(await operation(run,service=>service.get(c.token,c.expected,c.membership,c.assignment,c.occurrence)))
  })
  router.get<ClientParams>('/result',async(req,res)=>{
    const c=clientContext(req)
    res.json(await operation(run,service=>service.clientResult(c.token,c.expected,c.membership,c.assignment,c.occurrence)))
  })
  router.post<ClientParams>('/',requireJson,json,async(req,res)=>{
    const c=clientContext(req);parse(attemptStart,req.body)
    const result=await operation(run,service=>service.start(c.token,c.expected,c.membership,c.assignment,c.occurrence))
    res.status(result.created?201:200).json({attempt:result.attempt})
  })
  router.patch<ClientParams>('/',requireJson,json,async(req,res)=>{
    const c=clientContext(req),input=parse(attemptSave,req.body)
    res.json(await operation(run,service=>service.save(c.token,c.expected,c.membership,c.assignment,input,c.occurrence)))
  })
  router.post<ClientParams>('/submit',requireJson,json,async(req,res)=>{
    const c=clientContext(req),input=parse(attemptSubmit,req.body)
    res.json(await operation(run,service=>service.submit(c.token,c.expected,c.membership,c.assignment,input.expectedRevision,c.occurrence)))
  })
  return router
}
type PsychParams={cardId:string;assignmentId:string;occurrenceId?:string}
function psychContext(req:express.Request<PsychParams>,res:Response){
  noQuery(req.originalUrl)
  return [req.cookies?.pf_session as unknown,owner(res) as string,parse(attemptId,req.params.cardId),parse(attemptId,req.params.assignmentId),
    req.params.occurrenceId===undefined?undefined:parse(attemptId,req.params.occurrenceId)] as const
}
export function createPsychAttemptRouter(run:AttemptTransactionRunner=actual){
  const router=Router({mergeParams:true})
  router.use(noStore,requireSameOrigin,cookieParser(),requirePsychologist,expectedPsych)
  router.get<PsychParams>('/result',async(req,res)=>{
    const context=psychContext(req,res)
    res.json(await operation(run,service=>service.psychResult(...context)))
  })
  router.post<PsychParams>('/result/release',requireJson,releaseJson,async(req,res)=>{
    const context=psychContext(req,res)
    parse(releaseInput,req.body)
    res.json(await operation(run,service=>service.releaseResult(...context)))
  })
  router.get<PsychParams>('/',async(req,res)=>{
    noQuery(req.originalUrl)
    const cardId=parse(attemptId,req.params.cardId),assignmentId=parse(attemptId,req.params.assignmentId)
    res.json(await operation(run,service=>service.getPsych(owner(res),cardId,assignmentId,req.params.occurrenceId===undefined?undefined:parse(attemptId,req.params.occurrenceId))))
  })
  return router
}
