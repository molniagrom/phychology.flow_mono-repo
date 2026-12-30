import cookieParser from 'cookie-parser'
import express,{Router,type RequestHandler,type Response} from 'express'
import {rateLimit} from 'express-rate-limit'
import {pool} from '../../db/pool.js'
import {requirePsychologist} from '../auth/auth.controller.js'
import {AuthError} from '../auth/auth.errors.js'
import {requireSameOrigin} from '../auth/request-origin.js'
import {COOKIE_NAME} from '../client-identity/client-identity.repository.js'
import {assignmentId,assignmentPage} from '../test-assignments/assignment.schemas.js'
import {methodCreate,methodAppend,resultCreate,resultCorrect} from './external.schemas.js'
import {ExternalError,withExternalTransaction,type ExternalService} from './external.service.js'
export type ExternalTransactionRunner=<T>(work:(service:ExternalService)=>Promise<T>)=>Promise<T>
const actual:ExternalTransactionRunner=work=>withExternalTransaction(pool,work)
const noStore:RequestHandler=(_req,res,next)=>{res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');next()}
const invalid=()=>new AuthError(422,'VALIDATION_ERROR','Invalid external result input')
const requireJson:RequestHandler=(req,_res,next)=>{if(!req.is('application/json')){next(new AuthError(415,'UNSUPPORTED_MEDIA_TYPE','Expected application/json'));return}next()}
const json=express.json({limit:'16kb'})
function parse<T>(schema:{safeParse(value:unknown):{success:true;data:T}|{success:false}},value:unknown):T{
  const r=schema.safeParse(value);if(!r.success)throw invalid();return r.data
}
function noQuery(url:string){if(url.includes('?'))throw invalid()}
function pageQuery(url:string){
  const at=url.indexOf('?'),values:Record<string,number>={page:1,limit:20},seen=new Set<string>()
  for(const [key,value] of new URLSearchParams(at<0?'':url.slice(at+1))){
    if(!['page','limit'].includes(key)||seen.has(key)||!(/^[1-9][0-9]*$/).test(value))throw invalid()
    seen.add(key);values[key]=Number(value)
  }
  return parse(assignmentPage,values)
}
function owner(res:Response){
  if(res.locals.user?.role!=='PSYCHOLOGIST')throw new AuthError(401,'UNAUTHENTICATED','Authentication required')
  return res.locals.user.id
}
const expectedPsych:RequestHandler=(req,res,next)=>{
  const expected=assignmentId.safeParse(req.get('X-Expected-Psychologist-Id'))
  if(!expected.success||expected.data!==owner(res)){next(new AuthError(409,'SESSION_CHANGED','Session changed'));return}
  next()
}
function clientExpected(raw:unknown){const expected=assignmentId.safeParse(raw);return expected.success?expected.data:undefined}
async function operation<T>(run:ExternalTransactionRunner,work:(service:ExternalService)=>Promise<T>):Promise<T>{
  try{return await run(work)}catch(error){
    if(!(error instanceof ExternalError))throw error
    if(error.code==='VALIDATION_ERROR')throw invalid()
    if(error.code==='NOT_FOUND')throw new AuthError(404,'NOT_FOUND','External record unavailable')
    if(error.code==='UNAUTHENTICATED')throw new AuthError(401,'UNAUTHENTICATED','Authentication required')
    throw new AuthError(409,error.code,'External record conflict')
  }
}
function limiter(psych:boolean){return rateLimit({windowMs:60000,limit:30,standardHeaders:true,legacyHeaders:false,skip:req=>['GET','HEAD','OPTIONS'].includes(req.method),
  ...(psych?{keyGenerator:(_req:express.Request,res:Response)=>'PSYCHOLOGIST:'+owner(res)}:{}),
  handler:(_req,res)=>{res.status(429).json({error:{code:'RATE_LIMITED',message:'Too many requests'}})}})}
export function createExternalMethodRouter(run:ExternalTransactionRunner=actual){
  const router=Router()
  router.use(noStore,requireSameOrigin,cookieParser(),requirePsychologist,expectedPsych,limiter(true))
  router.get('/',async(req,res)=>res.json(await operation(run,s=>s.listMethods(req.cookies?.pf_session,owner(res),pageQuery(req.originalUrl)))))
  router.post('/',requireJson,json,async(req,res)=>{
    noQuery(req.originalUrl);const input=parse(methodCreate,req.body)
    const result=await operation(run,s=>s.createMethod(req.cookies?.pf_session,owner(res),input))
    res.status(result.created?201:200).json({method:result.method})
  })
  router.get<{versionId:string}>('/versions/:versionId',async(req,res)=>{
    noQuery(req.originalUrl);const id=parse(assignmentId,req.params.versionId)
    res.json(await operation(run,s=>s.getMethod(req.cookies?.pf_session,owner(res),id)))
  })
  router.post<{methodId:string}>('/:methodId/versions',requireJson,json,async(req,res)=>{
    noQuery(req.originalUrl);const id=parse(assignmentId,req.params.methodId),input=parse(methodAppend,req.body)
    res.status(201).json(await operation(run,s=>s.appendMethod(req.cookies?.pf_session,owner(res),id,input)))
  })
  return router
}
export function createPsychExternalResultRouter(run:ExternalTransactionRunner=actual){
  const router=Router({mergeParams:true})
  router.use(noStore,requireSameOrigin,cookieParser(),requirePsychologist,expectedPsych,limiter(true))
  function context(req:express.Request<{cardId:string;assignmentId:string}>,res:Response){
    noQuery(req.originalUrl)
    return [req.cookies?.pf_session,owner(res),parse(assignmentId,req.params.cardId),parse(assignmentId,req.params.assignmentId)] as const
  }
  router.get<{cardId:string;assignmentId:string}>('/',async(req,res)=>res.json(await operation(run,s=>s.getPsych(...context(req,res)))))
  router.post<{cardId:string;assignmentId:string}>('/',requireJson,json,async(req,res)=>{
    const args=context(req,res),input=parse(resultCreate,req.body),r=await operation(run,s=>s.createPsych(...args,input))
    res.status(r.created?201:200).json({record:r.record})
  })
  router.patch<{cardId:string;assignmentId:string}>('/',requireJson,json,async(req,res)=>{
    const args=context(req,res),input=parse(resultCorrect,req.body)
    res.json(await operation(run,s=>s.correctPsych(...args,input)))
  })
  return router
}
export function createClientExternalResultRouter(run:ExternalTransactionRunner=actual){
  const router=Router({mergeParams:true})
  router.use(noStore,requireSameOrigin,cookieParser(),limiter(false))
  function context(req:express.Request<{membershipId:string;assignmentId:string}>){
    noQuery(req.originalUrl)
    return [req.cookies?.[COOKIE_NAME],clientExpected(req.get('X-Expected-Client-Id')),parse(assignmentId,req.params.membershipId),parse(assignmentId,req.params.assignmentId)] as const
  }
  router.get<{membershipId:string;assignmentId:string}>('/',async(req,res)=>res.json(await operation(run,s=>s.getClient(...context(req)))))
  router.post<{membershipId:string;assignmentId:string}>('/',requireJson,json,async(req,res)=>{
    const args=context(req),input=parse(resultCreate,req.body),r=await operation(run,s=>s.createClient(...args,input))
    res.status(r.created?201:200).json({record:r.record})
  })
  router.patch<{membershipId:string;assignmentId:string}>('/',requireJson,json,async(req,res)=>{
    const args=context(req),input=parse(resultCorrect,req.body)
    res.json(await operation(run,s=>s.correctClient(...args,input)))
  })
  return router
}