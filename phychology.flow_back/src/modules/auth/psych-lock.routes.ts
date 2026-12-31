import express,{Router,type RequestHandler} from 'express'
import cookieParser from 'cookie-parser'
import {rateLimit} from 'express-rate-limit'
import {z} from 'zod'
import {AuthError} from './auth.errors.js'
import {requirePsychologist} from './auth.controller.js'
import {requireSameOrigin,isRequestOriginAllowed} from './request-origin.js'
import {runLock,unlock} from './psych-lock.service.js'
import {sessionCookieOptions} from './session.js'
import {modes} from './psych-lock.repository.js'
const noStore:RequestHandler=(_req,res,next)=>{res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');next()}
const invalid=()=>new AuthError(422,'VALIDATION_ERROR','Invalid request')
const rateDenied:RequestHandler=(_req,res)=>{res.status(429).json({error:{code:'RATE_LIMITED',message:'Too many requests'}})}
const noQuery:RequestHandler=(req,_res,next)=>{if(req.originalUrl.includes('?'))throw invalid();next()}
const expected=(req:express.Request)=>{const parsed=z.uuid().safeParse(req.get('X-Expected-Psychologist-Id'));if(!parsed.success)throw new AuthError(409,'SESSION_CHANGED','Session changed');return parsed.data.toLowerCase()}
const json:RequestHandler=(req,res,next)=>{if(!req.is('application/json'))throw new AuthError(415,'UNSUPPORTED_MEDIA_TYPE','Expected JSON');next()}
const explicit=express.json({limit:'4kb',inflate:false,verify(_req,_res,buf,encoding){if(encoding!=='utf-8'||!buf.toString('utf8').trim().startsWith('{'))throw invalid()}})
function parse<T>(schema:z.ZodType<T>,value:unknown){const p=schema.safeParse(value);if(!p.success)throw invalid();return p.data}
const empty=z.strictObject({})
const settings=z.strictObject({expectedRevision:z.number().int().positive(),autoLockMode:z.enum(modes)})
const proofSchema=z.strictObject({lockChallenge:z.string().min(1).max(100),password:z.string().min(1).max(128)})
const crossSite:RequestHandler=(req,_res,next)=>{
  if(req.get('Sec-Fetch-Site')==='cross-site')throw new AuthError(403,'ORIGIN_FORBIDDEN','Origin denied')
  const origin=req.get('Origin');if(origin&&!isRequestOriginAllowed('POST',origin,process.env.APP_ORIGIN,process.env.NODE_ENV,process.env.DEV_APP_ORIGIN))throw new AuthError(403,'ORIGIN_FORBIDDEN','Origin denied')
  next()
}
export function createPsychLockRouter(){
  const router=Router()
  router.use((req,_res,next)=>{if(!['/lock-state','/lock','/activity','/unlock'].includes(req.path))return next('router');next()},noStore,requireSameOrigin,crossSite,cookieParser(),noQuery,rateLimit({windowMs:60000,limit:120,standardHeaders:true,legacyHeaders:false,handler:rateDenied}))
  router.get('/lock-state',async(req,res)=>{if(req.originalUrl.includes('?'))throw invalid();const claim=req.get('X-Expected-Psychologist-Id')===undefined?undefined:expected(req);res.json(await runLock(s=>s.read(req.cookies?.pf_session,claim)))})
  router.post('/lock',json,explicit,async(req,res)=>{parse(empty,req.body);res.json(await runLock(s=>s.lock(req.cookies?.pf_session,expected(req))))})
  router.post('/activity',json,explicit,async(req,res)=>{parse(empty,req.body);res.json(await runLock(s=>s.activity(req.cookies?.pf_session,expected(req))))})
  router.post('/unlock',rateLimit({windowMs:60000,limit:8,standardHeaders:true,legacyHeaders:false,handler:rateDenied}),json,explicit,async(req,res)=>{
    if(typeof req.body?.lockChallenge!=='string'||!req.body.lockChallenge)throw new AuthError(409,'LOCK_CHALLENGE_INVALID','Lock challenge unavailable')
    const p=parse(proofSchema,req.body),result=await unlock(req.cookies?.pf_session,p.lockChallenge,p.password)
    res.cookie('pf_session',result.token,{...sessionCookieOptions,expires:result.expiresAt});res.json(result.state)
  })
  return router
}
export function createPsychSettingsRouter(){
  const router=Router()
  router.use(noStore,requireSameOrigin,cookieParser(),requirePsychologist,noQuery,rateLimit({windowMs:60000,limit:60,standardHeaders:true,legacyHeaders:false,handler:rateDenied,keyGenerator:(_req,res)=>'PSYCH_SETTINGS:'+res.locals.user?.id}))
  router.get('/',async(req,res)=>{if(req.originalUrl.includes('?'))throw invalid();res.json(await runLock(s=>s.getSettings(req.cookies?.pf_session,expected(req))))})
  router.patch('/',json,explicit,async(req,res)=>{const p=parse(settings,req.body);res.json(await runLock(s=>s.patchSettings(req.cookies?.pf_session,expected(req),p.expectedRevision,p.autoLockMode)))})
  return router
}
