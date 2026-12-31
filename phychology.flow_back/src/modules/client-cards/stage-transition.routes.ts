import express,{Router,type RequestHandler,type Response} from 'express'
import cookieParser from 'cookie-parser'
import {rateLimit} from 'express-rate-limit'
import {z} from 'zod'
import {recommendationWrite,planInput,confirmationInput} from './stage-recommendation.schemas.js'
import {pool} from '../../db/pool.js'
import {requirePsychologist} from '../auth/auth.controller.js'
import {requireSameOrigin} from '../auth/request-origin.js'
import {AuthError} from '../auth/auth.errors.js'
import {assignmentId} from '../test-assignments/assignment.schemas.js'
import {withStageTransitionTransaction,type StageTransitionService} from './stage-transition.service.js'
export type StageTransitionRunner=<T>(work:(service:StageTransitionService)=>Promise<T>)=>Promise<T>
const actual:StageTransitionRunner=work=>withStageTransitionTransaction(pool,work)
const input=z.strictObject({clientRequestId:assignmentId,expectedStageRevision:z.number().int().min(1).max(2147483646),targetStageId:assignmentId})
const invalid=()=>new AuthError(422,'VALIDATION_ERROR','Invalid stage selection')
function owner(res:Response){const actor=res.locals.user;if(actor?.role!=='PSYCHOLOGIST')throw new AuthError(401,'UNAUTHENTICATED','Authentication required');return actor.id}
const headers:RequestHandler=(req,res,next)=>{res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');if(req.originalUrl.includes('?'))throw invalid();next()}
const expected:RequestHandler=(req,res,next)=>{const id=assignmentId.safeParse(req.get('X-Expected-Psychologist-Id'));if(!id.success||id.data!==owner(res))throw new AuthError(409,'SESSION_CHANGED','Session changed');next()}
const json:RequestHandler=(req,_res,next)=>{if(!req.is('application/json'))throw new AuthError(415,'UNSUPPORTED_MEDIA_TYPE','Expected application/json');next()}
export function createStageTransitionRouter(run:StageTransitionRunner=actual){
  const router=Router({mergeParams:true})
  router.use(headers,requireSameOrigin,cookieParser(),requirePsychologist,expected)
  router.use(rateLimit({windowMs:60000,limit:30,standardHeaders:true,legacyHeaders:false,keyGenerator:(_req,res)=>'PSYCHOLOGIST:'+owner(res),
    handler:(_req,res)=>{res.status(429).json({error:{code:'RATE_LIMITED',message:'Too many requests'}})}}))
  router.get('/',async(req,res)=>{
    const id=assignmentId.safeParse((req.params as {cardId?:string}).cardId);if(!id.success)throw invalid()
    res.json(await run(s=>s.preview(req.cookies?.pf_session,owner(res),id.data)))
  })
  router.post('/',json,express.json({limit:'16kb'}),async(req,res)=>{
    const id=assignmentId.safeParse((req.params as {cardId?:string}).cardId),body=input.safeParse(req.body);if(!id.success||!body.success)throw invalid()
    const result=await run(s=>s.confirm(req.cookies?.pf_session,owner(res),id.data,body.data))
    res.status(result.created?201:200).json({transition:result.transition})
  })
  router.post('/preview',json,express.json({limit:'128kb'}),async(req,res)=>{
    const id=assignmentId.safeParse((req.params as {cardId?:string}).cardId),body=planInput.safeParse(req.body)
    if(!id.success||!body.success)throw invalid()
    res.json(await run(s=>s.recommendations.previewPlan(req.cookies?.pf_session,owner(res),id.data,body.data)))
  })
  router.post('/confirm',json,express.json({limit:'128kb'}),async(req,res)=>{
    const id=assignmentId.safeParse((req.params as {cardId?:string}).cardId),body=confirmationInput.safeParse(req.body)
    if(!id.success||!body.success)throw invalid()
    const result=await run(s=>s.recommendations.confirmPlan(req.cookies?.pf_session,owner(res),id.data,body.data))
    const {created,...receipt}=result;res.status(created?201:200).json(receipt)
  })
  return router
}

export function createStageRecommendationRouter(run:StageTransitionRunner=actual){
  const router=Router({mergeParams:true})
  router.use(headers,requireSameOrigin,cookieParser(),requirePsychologist,expected)
  router.use(rateLimit({windowMs:60000,limit:30,standardHeaders:true,legacyHeaders:false,keyGenerator:(_req,res)=>'PSYCHOLOGIST:'+owner(res),
    handler:(_req,res)=>{res.status(429).json({error:{code:'RATE_LIMITED',message:'Too many requests'}})}}))
  function params(value:unknown){
    const parsed=z.strictObject({protocolVersionId:assignmentId,stageId:assignmentId}).safeParse(value)
    if(!parsed.success)throw invalid()
    return parsed.data
  }
  router.get('/',async(req,res)=>{
    const p=params(req.params);res.json(await run(s=>s.recommendations.get(req.cookies?.pf_session,owner(res),p.protocolVersionId,p.stageId)))
  })
  router.put('/',json,express.json({limit:'128kb'}),async(req,res)=>{
    const p=params(req.params),body=recommendationWrite.safeParse(req.body);if(!body.success)throw invalid()
    res.json(await run(s=>s.recommendations.put(req.cookies?.pf_session,owner(res),p.protocolVersionId,p.stageId,body.data)))
  })
  return router
}