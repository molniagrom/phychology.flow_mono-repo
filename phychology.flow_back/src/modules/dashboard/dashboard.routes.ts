import {Router,type RequestHandler,type Response} from 'express'
import cookieParser from 'cookie-parser'
import {rateLimit} from 'express-rate-limit'
import {pool} from '../../db/pool.js'
import {requirePsychologist} from '../auth/auth.controller.js'
import {requireSameOrigin} from '../auth/request-origin.js'
import {AuthError} from '../auth/auth.errors.js'
import {assignmentId,assignmentPage} from '../test-assignments/assignment.schemas.js'
import {DashboardError,withDashboardTransaction,type DashboardService} from './dashboard.service.js'
export type DashboardTransactionRunner=<T>(work:(service:DashboardService)=>Promise<T>)=>Promise<T>
const actual:DashboardTransactionRunner=work=>withDashboardTransaction(pool,work)
const noStore:RequestHandler=(_req,res,next)=>{res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');next()}
function owner(res:Response){const actor=res.locals.user;if(actor?.role!=='PSYCHOLOGIST')throw new AuthError(401,'UNAUTHENTICATED','Authentication required');return actor.id}
const expected:RequestHandler=(req,res,next)=>{
  const id=owner(res),claim=assignmentId.safeParse(req.get('X-Expected-Psychologist-Id'))
  if(!claim.success||claim.data!==id)throw new AuthError(409,'SESSION_CHANGED','Session changed')
  next()
}
export function createDashboardRouter(run:DashboardTransactionRunner=actual){
  const router=Router()
  router.use(noStore,requireSameOrigin,cookieParser(),requirePsychologist,expected)
  router.use(rateLimit({windowMs:60000,limit:60,standardHeaders:true,legacyHeaders:false,keyGenerator:(_req,res)=>'PSYCHOLOGIST:'+owner(res),
    handler:(_req,res)=>{res.status(429).json({error:{code:'RATE_LIMITED',message:'Too many requests'}})}}))
  function pageQuery(url:string){
    const i=url.indexOf('?'),params=new URLSearchParams(i<0?'':url.slice(i+1)),values:Record<string,number>={page:1,limit:20},seen=new Set<string>()
    for(const [key,value] of params){
      if(!['page','limit'].includes(key)||seen.has(key)||!/^[1-9][0-9]*$/.test(value))throw new AuthError(422,'VALIDATION_ERROR','Invalid dashboard query')
      seen.add(key);values[key]=Number(value)
    }
    const parsed=assignmentPage.safeParse(values)
    if(!parsed.success)throw new AuthError(422,'VALIDATION_ERROR','Invalid dashboard query')
    return parsed.data
  }
  router.get('/',async(req,res)=>{
    if(req.originalUrl.includes('?'))throw new AuthError(422,'VALIDATION_ERROR','Invalid dashboard query')
    try{res.json(await run(service=>service.summary(req.cookies?.pf_session,owner(res))))}
    catch(error){if(error instanceof DashboardError)throw new AuthError(401,'UNAUTHENTICATED','Authentication required');throw error}
  })
  router.get('/assignments',async(req,res)=>{
    const page=pageQuery(req.originalUrl)
    try{res.json(await run(service=>service.assignments(req.cookies?.pf_session,owner(res),page)))}
    catch(error){if(error instanceof DashboardError)throw new AuthError(401,'UNAUTHENTICATED','Authentication required');throw error}
  })
  router.get('/analytics',async(req,res)=>{
    if(req.originalUrl.includes('?'))throw new AuthError(422,'VALIDATION_ERROR','Invalid dashboard query')
    try{res.json(await run(service=>service.analytics(req.cookies?.pf_session,owner(res))))}
    catch(error){if(error instanceof DashboardError)throw new AuthError(401,'UNAUTHENTICATED','Authentication required');throw error}
  })
  return router
}
