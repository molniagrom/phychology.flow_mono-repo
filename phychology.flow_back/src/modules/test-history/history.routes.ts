import cookieParser from 'cookie-parser'
import {Router,type RequestHandler} from 'express'
import {pool} from '../../db/pool.js'
import {requirePsychologist} from '../auth/auth.controller.js'
import {AuthError} from '../auth/auth.errors.js'
import {requireSameOrigin} from '../auth/request-origin.js'
import {COOKIE_NAME} from '../client-identity/client-identity.repository.js'
import {assignmentId,assignmentPage} from '../test-assignments/assignment.schemas.js'
import {HistoryError,withHistoryTransaction,type HistoryService} from './history.service.js'

export type HistoryTransactionRunner=<T>(work:(service:HistoryService)=>Promise<T>)=>Promise<T>
const actual:HistoryTransactionRunner=work=>withHistoryTransaction(pool,work)
const noStore:RequestHandler=(_req,res,next)=>{res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');next()}
const invalid=()=>new AuthError(422,'VALIDATION_ERROR','Invalid history query')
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
function trendQuery(url:string){
  const at=url.indexOf('?'),values=new Map<string,string>()
  for(const [key,value] of new URLSearchParams(at<0?'':url.slice(at+1))){
    if(!['versionId','scaleId','limit'].includes(key)||values.has(key))throw invalid()
    values.set(key,value)
  }
  const versionId=parse(assignmentId,values.get('versionId')),scaleId=parse(assignmentId,values.get('scaleId'))
  const raw=values.get('limit')??'200',limit=Number(raw)
  if(!/^[1-9][0-9]*$/.test(raw)||!Number.isSafeInteger(limit)||limit>200)throw invalid()
  return {versionId,scaleId,limit}
}
async function operation<T>(run:HistoryTransactionRunner,work:(service:HistoryService)=>Promise<T>):Promise<T>{
  try{return await run(work)}catch(error){
    if(!(error instanceof HistoryError))throw error
    if(error.code==='NOT_FOUND')throw new AuthError(404,'NOT_FOUND','History unavailable')
    if(error.code==='SESSION_CHANGED')throw new AuthError(409,'SESSION_CHANGED','Session changed')
    throw new AuthError(401,'UNAUTHENTICATED','Authentication required')
  }
}
export function createPsychHistoryRouter(run:HistoryTransactionRunner=actual){
  const router=Router({mergeParams:true})
  router.use(noStore,requireSameOrigin,cookieParser(),requirePsychologist)
  router.get<{cardId:string}>('/',async(req,res)=>{
    const actor=res.locals.user
    if(actor?.role!=='PSYCHOLOGIST')throw new AuthError(401,'UNAUTHENTICATED','Authentication required')
    const expected=assignmentId.safeParse(req.get('X-Expected-Psychologist-Id'))
    if(!expected.success||expected.data!==actor.id)throw new AuthError(409,'SESSION_CHANGED','Session changed')
    const cardId=parse(assignmentId,req.params.cardId),page=pageQuery(req.originalUrl)
    res.json(await operation(run,service=>service.psych(req.cookies?.pf_session,actor.id,cardId,page)))
  })
  router.get<{cardId:string}>('/trend',async(req,res)=>{
    const actor=res.locals.user
    if(actor?.role!=='PSYCHOLOGIST')throw new AuthError(401,'UNAUTHENTICATED','Authentication required')
    const expected=assignmentId.safeParse(req.get('X-Expected-Psychologist-Id'))
    if(!expected.success||expected.data!==actor.id)throw new AuthError(409,'SESSION_CHANGED','Session changed')
    const cardId=parse(assignmentId,req.params.cardId),selection=trendQuery(req.originalUrl)
    res.json(await operation(run,service=>service.psychTrend(req.cookies?.pf_session,actor.id,cardId,selection)))
  })
  return router
}
export function createClientHistoryRouter(run:HistoryTransactionRunner=actual){
  const router=Router({mergeParams:true})
  router.use(noStore,requireSameOrigin,cookieParser())
  router.get<{membershipId:string}>('/',async(req,res)=>{
    const membershipId=parse(assignmentId,req.params.membershipId),page=pageQuery(req.originalUrl)
    const expected=assignmentId.safeParse(req.get('X-Expected-Client-Id'))
    res.json(await operation(run,service=>service.client(req.cookies?.[COOKIE_NAME],expected.success?expected.data:undefined,membershipId,page)))
  })
  router.get<{membershipId:string}>('/trend',async(req,res)=>{
    const membershipId=parse(assignmentId,req.params.membershipId),selection=trendQuery(req.originalUrl)
    const expected=assignmentId.safeParse(req.get('X-Expected-Client-Id'))
    res.json(await operation(run,service=>service.clientTrend(req.cookies?.[COOKIE_NAME],expected.success?expected.data:undefined,membershipId,selection)))
  })
  return router
}