import cookieParser from 'cookie-parser'
import express,{Router,type RequestHandler,type Response} from 'express'
import {rateLimit} from 'express-rate-limit'
import {pool} from '../../db/pool.js'
import {AuthError} from '../auth/auth.errors.js'
import {requirePsychologist} from '../auth/auth.controller.js'
import {requireSameOrigin} from '../auth/request-origin.js'
import {COOKIE_NAME} from '../client-identity/client-identity.repository.js'
import {assignmentId} from '../test-assignments/assignment.schemas.js'
import {intakePatch,intakeSubmit} from './intake.schemas.js'
import {withIntakeTransaction,type IntakeService} from './intake.service.js'
export type IntakeTransactionRunner=<T>(work:(service:IntakeService)=>Promise<T>)=>Promise<T>
const actual:IntakeTransactionRunner=work=>withIntakeTransaction(pool,work)
const invalid=()=>new AuthError(422,'VALIDATION_ERROR','Invalid intake')
function parse<T>(schema:{safeParse(v:unknown):{success:true;data:T}|{success:false}},value:unknown):T{const r=schema.safeParse(value);if(!r.success)throw invalid();return r.data}
const headers:RequestHandler=(req,res,next)=>{res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');if(req.originalUrl.includes('?'))throw invalid();next()}
const requireJson:RequestHandler=(req,_res,next)=>{if(!req.is('application/json'))throw new AuthError(415,'UNSUPPORTED_MEDIA_TYPE','Expected application/json');next()}
const json=express.json({limit:'16kb'})
function expected(value:unknown){const r=assignmentId.safeParse(value);return r.success?r.data:undefined}
function owner(res:Response){const actor=res.locals.user;if(actor?.role!=='PSYCHOLOGIST')throw new AuthError(401,'UNAUTHENTICATED','Authentication required');return actor.id}
const psychExpected:RequestHandler=(req,res,next)=>{if(expected(req.get('X-Expected-Psychologist-Id'))!==owner(res))throw new AuthError(409,'SESSION_CHANGED','Session changed');next()}
const limiter=()=>rateLimit({windowMs:60000,limit:120,standardHeaders:true,legacyHeaders:false,handler:(_req,res)=>res.status(429).json({error:{code:'RATE_LIMITED',message:'Too many requests'}})})
export function createClientIntakeRouter(run:IntakeTransactionRunner=actual){
  const router=Router({mergeParams:true});router.use(headers,requireSameOrigin,cookieParser(),limiter())
  router.get<{membershipId:string}>('/',async(req,res)=>res.json(await run(s=>s.get(req.cookies?.[COOKIE_NAME],expected(req.get('X-Expected-Client-Id')),parse(assignmentId,req.params.membershipId)))))
  router.patch<{membershipId:string}>('/',requireJson,json,async(req,res)=>res.json(await run(s=>s.patch(req.cookies?.[COOKIE_NAME],expected(req.get('X-Expected-Client-Id')),parse(assignmentId,req.params.membershipId),parse(intakePatch,req.body)))))
  router.post<{membershipId:string}>('/submit',requireJson,json,async(req,res)=>res.json(await run(s=>s.submit(req.cookies?.[COOKIE_NAME],expected(req.get('X-Expected-Client-Id')),parse(assignmentId,req.params.membershipId),parse(intakeSubmit,req.body).expectedRevision))))
  return router
}
export function createPsychIntakeRouter(run:IntakeTransactionRunner=actual){
  const router=Router({mergeParams:true});router.use(headers,requireSameOrigin,cookieParser(),requirePsychologist,psychExpected,limiter())
  router.get<{cardId:string}>('/',async(req,res)=>res.json(await run(s=>s.psych(req.cookies?.pf_session,owner(res),parse(assignmentId,req.params.cardId)))))
  return router
}
