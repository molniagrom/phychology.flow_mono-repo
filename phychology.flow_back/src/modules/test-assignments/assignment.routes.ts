import {bundleCreate} from './bundle.schemas.js'
import cookieParser from 'cookie-parser'
import express,{Router,type RequestHandler,type Response} from 'express'
import {rateLimit} from 'express-rate-limit'
import {pool} from '../../db/pool.js'
import {requirePsychologist} from '../auth/auth.controller.js'
import {AuthError} from '../auth/auth.errors.js'
import {requireSameOrigin} from '../auth/request-origin.js'
import {COOKIE_NAME} from '../client-identity/client-identity.repository.js'
import {continuationPreview,continuationConfirm,assignmentId,assignmentCreateWithCatalog,assignmentPage,occurrenceDecision} from './assignment.schemas.js'
import {AssignmentError,withAssignmentTransaction,type AssignmentService} from './assignment.service.js'

export type AssignmentTransactionRunner=<T>(work:(service:AssignmentService)=>Promise<T>)=>Promise<T>
const actual:AssignmentTransactionRunner=work=>withAssignmentTransaction(pool,work)
const noStore:RequestHandler=(_req,res,next)=>{res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');next()}
const invalid=()=>new AuthError(422,'VALIDATION_ERROR','Проверьте данные запроса')
const requireJson:RequestHandler=(req,_res,next)=>{if(!req.is('application/json')){next(new AuthError(415,'UNSUPPORTED_MEDIA_TYPE','Ожидается application/json'));return}next()}
function parse<T>(schema:{safeParse(value:unknown):{success:true;data:T}|{success:false}},value:unknown):T{
  const r=schema.safeParse(value);if(!r.success)throw invalid();return r.data
}
function pageQuery(url:string){
  const at=url.indexOf('?'),values:Record<string,number>={page:1,limit:20},seen=new Set<string>()
  for(const [key,value] of new URLSearchParams(at<0?'':url.slice(at+1))){
    if(!['page','limit'].includes(key)||seen.has(key)||!(/^[1-9][0-9]*$/).test(value))throw invalid()
    seen.add(key);values[key]=Number(value)
  }
  return parse(assignmentPage,values)
}
function requireNoQuery(url:string){if(url.includes('?'))throw invalid()}
function owner(res:Response){
  if(res.locals.user?.role!=='PSYCHOLOGIST')throw new AuthError(401,'UNAUTHENTICATED','Необходимо войти')
  return res.locals.user.id
}
const expectedPsych:RequestHandler=(req,res,next)=>{
  const expected=assignmentId.safeParse(req.get('X-Expected-Psychologist-Id'))
  if(!expected.success||expected.data!==owner(res)){next(new AuthError(409,'SESSION_CHANGED','Сессия изменилась. Обновите страницу'));return}
  next()
}
function expectedClient(value:unknown){const r=assignmentId.safeParse(value);return r.success?r.data:undefined}
async function operation<T>(run:AssignmentTransactionRunner,work:(service:AssignmentService)=>Promise<T>):Promise<T>{
  try{return await run(work)}catch(error){
    if(!(error instanceof AssignmentError))throw error
    switch(error.code){
      case 'NOT_FOUND':throw new AuthError(404,'NOT_FOUND','Назначение недоступно')
      case 'VALIDATION_ERROR':throw invalid()
      case 'UNAUTHENTICATED':throw new AuthError(401,'UNAUTHENTICATED','Необходимо войти')
      case 'SESSION_CHANGED':throw new AuthError(409,'SESSION_CHANGED','Сессия изменилась. Обновите страницу')
      case 'CATALOG_CONFLICT':throw new AuthError(409,'CATALOG_CONFLICT','Catalog version changed')
      case 'EXTERNAL_URL_BLOCKED':throw new AuthError(409,'EXTERNAL_URL_BLOCKED','External URL blocked')
      case 'ASSIGNMENT_CONFLICT':throw new AuthError(409,'ASSIGNMENT_CONFLICT','Запрос назначения уже использован с другими данными')
      case 'OCCURRENCE_PAUSED':throw new AuthError(409,'OCCURRENCE_PAUSED','Психолог уточняет расписание')
      case 'OCCURRENCE_DECISION_CONFLICT':throw new AuthError(409,'OCCURRENCE_DECISION_CONFLICT','Решение или прохождение изменилось')
      case 'OCCURRENCE_TRANSFER_INVALID':throw new AuthError(422,'OCCURRENCE_TRANSFER_INVALID','Нет безопасного окна переноса на эту дату')
      case 'OCCURRENCE_NOT_CURRENT':throw new AuthError(409,'OCCURRENCE_NOT_CURRENT','Прохождение не является текущим')
      case 'ASSIGNMENT_FINISHED':throw new AuthError(409,'ASSIGNMENT_FINISHED','Assignment finished')
      case 'ASSIGNMENT_NOT_OPEN':throw new AuthError(409,'ASSIGNMENT_NOT_OPEN','Назначение ещё недоступно')
    }
  }
}
function scoped<T extends {authorizePsych:(token:unknown,owner:string)=>Promise<unknown>}>(run:<R>(work:(repo:T)=>Promise<R>)=>Promise<R>,token:unknown,owner:string){return <R>(work:(repo:T)=>Promise<R>)=>run(async repo=>{await repo.authorizePsych(token,owner);return work(repo)})}
export function createPsychAssignmentRouter(run:AssignmentTransactionRunner=actual){
  const router=Router({mergeParams:true})
  router.use(noStore,requireSameOrigin,cookieParser(),requirePsychologist,expectedPsych)
  router.use(rateLimit({windowMs:60000,limit:20,standardHeaders:true,legacyHeaders:false,
    skip:req=>['GET','HEAD','OPTIONS'].includes(req.method),keyGenerator:(_req,res)=>'PSYCHOLOGIST:'+owner(res),
    handler:(_req,res)=>{res.status(429).json({error:{code:'RATE_LIMITED',message:'Слишком много запросов. Попробуйте позже'}})}}))
  router.get<{cardId:string}>('/',async(req,res)=>{
    const id=parse(assignmentId,req.params.cardId),page=pageQuery(req.originalUrl)
    res.json(await operation(scoped(run,req.cookies?.pf_session,owner(res)), service =>service.listPsych(owner(res),id,page)))
  })
  router.get<{cardId:string;assignmentId:string}>('/:assignmentId/occurrences',async(req,res)=>{
    requireNoQuery(req.originalUrl)
    const cardId=parse(assignmentId,req.params.cardId),id=parse(assignmentId,req.params.assignmentId)
    res.json(await operation(scoped(run,req.cookies?.pf_session,owner(res)), service =>service.listPsychOccurrences(owner(res),cardId,id)))
  })
  router.post<{cardId:string;assignmentId:string}>('/:assignmentId/continuations/preview',requireJson,express.json({limit:'16kb'}),async(req,res)=>{
    requireNoQuery(req.originalUrl)
    const cardId=parse(assignmentId,req.params.cardId),id=parse(assignmentId,req.params.assignmentId)
    const input=parse(continuationPreview,req.body)
    res.json(await operation(scoped(run,req.cookies?.pf_session,owner(res)),service=>service.previewContinuation(owner(res),cardId,id,input)))
  })
  router.post<{cardId:string;assignmentId:string}>('/:assignmentId/continuations/confirm',requireJson,express.json({limit:'16kb'}),async(req,res)=>{
    requireNoQuery(req.originalUrl)
    const cardId=parse(assignmentId,req.params.cardId),id=parse(assignmentId,req.params.assignmentId)
    const input=parse(continuationConfirm,req.body)
    const result=await operation(scoped(run,req.cookies?.pf_session,owner(res)),service=>service.confirmContinuation(owner(res),cardId,id,input))
    res.status(result.created?201:200).json(result.receipt)
  })
  router.post<{cardId:string;assignmentId:string;occurrenceId:string}>('/:assignmentId/occurrences/:occurrenceId/decision',requireJson,express.json({limit:'16kb'}),async(req,res)=>{
    requireNoQuery(req.originalUrl)
    const cardId=parse(assignmentId,req.params.cardId),id=parse(assignmentId,req.params.assignmentId),occurrenceId=parse(assignmentId,req.params.occurrenceId)
    const input=parse(occurrenceDecision,req.body)
    const result=await operation(scoped(run,req.cookies?.pf_session,owner(res)), service =>service.decideOccurrence(owner(res),cardId,id,occurrenceId,input))
    res.status(result.created?201:200).json({decision:result.decision,series:result.series})
  })
  router.post<{cardId:string}>('/bundle',requireJson,express.json({limit:'128kb'}),async(req,res)=>{
    requireNoQuery(req.originalUrl)
    const id=parse(assignmentId,req.params.cardId),input=parse(bundleCreate,req.body)
    const result=await operation(scoped(run,req.cookies?.pf_session,owner(res)),service=>service.createBundle(owner(res),id,input))
    res.status(result.created?201:200).json(result.receipt)
  })
  router.post<{cardId:string}>('/',requireJson,express.json({limit:'16kb'}),async(req,res)=>{
    requireNoQuery(req.originalUrl)
    const id=parse(assignmentId,req.params.cardId),input=parse(assignmentCreateWithCatalog,req.body)
    const result=await operation(scoped(run,req.cookies?.pf_session,owner(res)), service =>service.create(owner(res),id,input))
    res.status(result.created?201:200).json({assignment:result.assignment,
      ...('originalTotal' in result?{originalTotal:result.originalTotal}:{})})
  })
  return router
}
export function createClientAssignmentRouter(run:AssignmentTransactionRunner=actual){
  const router=Router({mergeParams:true})
  router.use(noStore,requireSameOrigin,cookieParser())
  router.get<{membershipId:string}>('/',async(req,res)=>{
    const membershipId=parse(assignmentId,req.params.membershipId),page=pageQuery(req.originalUrl)
    res.json(await operation(run,service=>service.listClient(req.cookies?.[COOKIE_NAME],expectedClient(req.get('X-Expected-Client-Id')),membershipId,page)))
  })
  router.get<{membershipId:string;assignmentId:string}>('/:assignmentId/occurrences',async(req,res)=>{
    requireNoQuery(req.originalUrl)
    const membershipId=parse(assignmentId,req.params.membershipId),id=parse(assignmentId,req.params.assignmentId)
    res.json(await operation(run,service=>service.listClientOccurrences(req.cookies?.[COOKIE_NAME],expectedClient(req.get('X-Expected-Client-Id')),membershipId,id)))
  })
  router.get<{membershipId:string;assignmentId:string;occurrenceId:string}>('/:assignmentId/occurrences/:occurrenceId',async(req,res)=>{
    requireNoQuery(req.originalUrl)
    const membershipId=parse(assignmentId,req.params.membershipId),id=parse(assignmentId,req.params.assignmentId),occurrenceId=parse(assignmentId,req.params.occurrenceId)
    const occurrence=await operation(run,service=>service.getOccurrenceContent(req.cookies?.[COOKIE_NAME],expectedClient(req.get('X-Expected-Client-Id')),membershipId,id,occurrenceId))
    res.json({occurrence})
  })
  router.get<{membershipId:string;assignmentId:string}>('/:assignmentId',async(req,res)=>{
    requireNoQuery(req.originalUrl)
    const membershipId=parse(assignmentId,req.params.membershipId),id=parse(assignmentId,req.params.assignmentId)
    const assignment=await operation(run,service=>service.getClient(req.cookies?.[COOKIE_NAME],expectedClient(req.get('X-Expected-Client-Id')),membershipId,id))
    res.json({assignment})
  })
  return router
}
