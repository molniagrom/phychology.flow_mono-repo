import cookieParser from 'cookie-parser'
import express,{Router,type RequestHandler} from 'express'
import {rateLimit} from 'express-rate-limit'
import {importPreview,importConfirm} from './import.schemas.js'
import {ImportConfirmError} from './import.service.js'
import {createWorkbook,parseWorkbook,xlsxMime,maxXlsxBytes,WorkbookError} from './import.workbook.js'
import {externalHistoricalCreate} from './external-history.schemas.js'
import {historicalCreate,historicalRelease} from './manual-history.schemas.js'
import {ManualHistoryError} from './manual-history.service.js'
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
    if(!['versionId','scaleId','limit','methodKind'].includes(key)||values.has(key))throw invalid()
    values.set(key,value)
  }
  const versionId=parse(assignmentId,values.get('versionId')),scaleId=parse(assignmentId,values.get('scaleId'))
  const raw=values.get('limit')??'200',limit=Number(raw)
  if(!/^[1-9][0-9]*$/.test(raw)||!Number.isSafeInteger(limit)||limit>200)throw invalid()
  const methodKind=values.get('methodKind')??'BUILT_IN'
  if(methodKind!=='BUILT_IN'&&methodKind!=='EXTERNAL')throw invalid()
  return {versionId,scaleId,limit,methodKind:methodKind as 'BUILT_IN'|'EXTERNAL'}
}
async function operation<T>(run:HistoryTransactionRunner,work:(service:HistoryService)=>Promise<T>):Promise<T>{
  try{return await run(work)}catch(error){
    if(error instanceof ImportConfirmError)throw new AuthError(409,error.code,'Import confirmation conflict')
    if(error instanceof ManualHistoryError){
      if(error.code==='VALIDATION_ERROR')throw invalid()
      if(error.code==='HISTORY_CONFLICT')throw new AuthError(409,'HISTORY_CONFLICT','Historical request already used')
      throw new AuthError(404,'NOT_FOUND','History unavailable')
    }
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
  const writeLimit=rateLimit({windowMs:60000,limit:30,standardHeaders:true,legacyHeaders:false,keyGenerator:(_req,res)=>'PSYCHOLOGIST:'+(res.locals.user?.id??'unknown'),
    handler:(_req,res)=>{res.status(429).json({error:{code:'RATE_LIMITED',message:'Too many requests'}})}})
  const requireJson:RequestHandler=(req,_res,next)=>{if(!req.is('application/json')){next(new AuthError(415,'UNSUPPORTED_MEDIA_TYPE','Expected application/json'));return}next()}
  const json=express.json({limit:'16kb'})
  const releaseJson=express.json({limit:'1kb',verify(_req,_res,buffer,encoding){
    if(encoding!=='utf-8'||!buffer.toString('utf8').trim().startsWith('{'))throw invalid()
  }})
  function actorOf(req:express.Request,res:express.Response){
    const actor=res.locals.user
    if(actor?.role!=='PSYCHOLOGIST')throw new AuthError(401,'UNAUTHENTICATED','Authentication required')
    const expected=assignmentId.safeParse(req.get('X-Expected-Psychologist-Id'))
    if(!expected.success||expected.data!==actor.id)throw new AuthError(409,'SESSION_CHANGED','Session changed')
    return actor.id as string
  }
  for(const [path,kind] of [['/history/test-versions','test'],['/history/protocol-versions','protocol']] as const){
    router.get<{cardId:string}>(path,async(req,res)=>{
      const owner=actorOf(req,res),cardId=parse(assignmentId,req.params.cardId),page=pageQuery(req.originalUrl)
      res.json(await operation(run,service=>service.manualVersions(req.cookies?.pf_session,owner,cardId,page,kind)))
    })
  }
  router.get<{cardId:string}>('/history/fields',async(req,res)=>{
    const owner=actorOf(req,res),cardId=parse(assignmentId,req.params.cardId)
    const at=req.originalUrl.indexOf('?'),pairs=[...new URLSearchParams(at<0?'':req.originalUrl.slice(at+1))]
    if(pairs.length!==1||pairs[0][0]!=='versionId')throw invalid()
    const versionId=parse(assignmentId,pairs[0][1])
    res.json(await operation(run,service=>service.manualFields(req.cookies?.pf_session,owner,cardId,versionId)))
  })
  router.post<{cardId:string}>('/history',writeLimit,requireJson,json,async(req,res)=>{
    const owner=actorOf(req,res),cardId=parse(assignmentId,req.params.cardId)
    if(req.originalUrl.includes('?'))throw invalid()
    const input=parse(historicalCreate,req.body)
    const result=await operation(run,service=>service.createManual(req.cookies?.pf_session,owner,cardId,input))
    res.status(result.created?201:200).json({record:result.record})
  })
  router.post<{cardId:string;recordId:string}>('/history/:recordId/release',writeLimit,requireJson,releaseJson,async(req,res)=>{
    const owner=actorOf(req,res),cardId=parse(assignmentId,req.params.cardId),recordId=parse(assignmentId,req.params.recordId)
    if(req.originalUrl.includes('?'))throw invalid()
    parse(historicalRelease,req.body)
    res.json(await operation(run,service=>service.releaseManual(req.cookies?.pf_session,owner,cardId,recordId)))
  })
  router.get<{cardId:string}>('/external-history/method-versions',async(req,res)=>{
    const owner=actorOf(req,res),cardId=parse(assignmentId,req.params.cardId),page=pageQuery(req.originalUrl)
    res.json(await operation(run,service=>service.externalVersions(req.cookies?.pf_session,owner,cardId,page)))
  })
  router.post<{cardId:string}>('/external-history',writeLimit,requireJson,json,async(req,res)=>{
    const owner=actorOf(req,res),cardId=parse(assignmentId,req.params.cardId)
    if(req.originalUrl.includes('?'))throw invalid()
    const input=parse(externalHistoricalCreate,req.body)
    const result=await operation(run,service=>service.createExternalHistory(req.cookies?.pf_session,owner,cardId,input))
    res.status(result.created?201:200).json({record:result.record})
  })
  router.post<{cardId:string;recordId:string}>('/external-history/:recordId/release',writeLimit,requireJson,releaseJson,async(req,res)=>{
    const owner=actorOf(req,res),cardId=parse(assignmentId,req.params.cardId),id=parse(assignmentId,req.params.recordId)
    if(req.originalUrl.includes('?'))throw invalid()
    parse(historicalRelease,req.body)
    res.json(await operation(run,service=>service.releaseExternalHistory(req.cookies?.pf_session,owner,cardId,id)))
  })
  const importScope:RequestHandler=async(req,res,next)=>{
    const owner=actorOf(req,res),cardId=parse(assignmentId,req.params.cardId)
    if(req.originalUrl.includes('?'))throw invalid()
    await operation(run,service=>service.importAuthorize(req.cookies?.pf_session,owner,cardId))
    next()
  }
  router.get<{cardId:string}>('/import/template',writeLimit,importScope,async(req,res)=>{
    const owner=actorOf(req,res),cardId=parse(assignmentId,req.params.cardId)
    const reference=await operation(run,service=>service.importTemplate(req.cookies?.pf_session,owner,cardId))
    const file=await createWorkbook(reference)
    res.setHeader('Content-Disposition','attachment; filename="historical-results.xlsx"')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.type(xlsxMime).send(file)
  })
  const requireXlsx:RequestHandler=(req,_res,next)=>{
    if(!req.is(xlsxMime)||!['identity',''].includes((req.get('Content-Encoding')??'').toLowerCase())){
      next(new AuthError(415,'UNSUPPORTED_MEDIA_TYPE','Expected uncompressed XLSX'));return
    }next()
  }
  router.post<{cardId:string}>('/import/preview-file',writeLimit,importScope,requireXlsx,express.raw({type:xlsxMime,limit:maxXlsxBytes,inflate:false}),async(req,res)=>{
    const owner=actorOf(req,res),cardId=parse(assignmentId,req.params.cardId)
    if(!Buffer.isBuffer(req.body))throw invalid()
    let rows
    try{rows=await parseWorkbook(req.body)}catch(error){if(error instanceof WorkbookError)throw new AuthError(422,'INVALID_WORKBOOK','Unsupported workbook structure');throw error}
    res.json(await operation(run,service=>service.importPreview(req.cookies?.pf_session,owner,cardId,rows)))
  })
  router.post<{cardId:string}>('/import/preview',writeLimit,importScope,requireJson,express.json({limit:'128kb',inflate:false}),async(req,res)=>{
    const owner=actorOf(req,res),cardId=parse(assignmentId,req.params.cardId),body=parse(importPreview,req.body)
    res.json(await operation(run,service=>service.importPreview(req.cookies?.pf_session,owner,cardId,body.rows)))
  })
  router.post<{cardId:string}>('/import/confirm',writeLimit,importScope,requireJson,express.json({limit:'128kb',inflate:false}),async(req,res)=>{
    const owner=actorOf(req,res),cardId=parse(assignmentId,req.params.cardId),body=parse(importConfirm,req.body)
    const result=await operation(run,service=>service.importConfirm(req.cookies?.pf_session,owner,cardId,body))
    res.status(result.created?201:200).json(result.receipt)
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