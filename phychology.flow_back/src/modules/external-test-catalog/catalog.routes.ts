import cookieParser from 'cookie-parser'
import express,{Router,type RequestHandler,type Response} from 'express'
import {rateLimit} from 'express-rate-limit'
import {z} from 'zod'
import {pool} from '../../db/pool.js'
import {requireAdmin,requireAdminReadOnly} from '../admin/admin.middleware.js'
import {adminCookie} from '../admin/admin.session.js'
import {requirePsychologist} from '../auth/auth.controller.js'
import {AuthError} from '../auth/auth.errors.js'
import {requireSameOrigin} from '../auth/request-origin.js'
import {assignmentId} from '../test-assignments/assignment.schemas.js'
import {createDraft,patchDraft,startDraft,publish,archive,block,release,catalogQuery} from './catalog.schemas.js'
import {withExternalCatalogTransaction,type ExternalCatalogService} from './catalog.service.js'
export type ExternalCatalogRunner=<T>(work:(service:ExternalCatalogService)=>Promise<T>)=>Promise<T>
const actual:ExternalCatalogRunner=work=>withExternalCatalogTransaction(pool,work)
const invalid=()=>new AuthError(422,'VALIDATION_ERROR','Invalid catalog input')
function parse<T>(schema:{safeParse(v:unknown):{success:true;data:T}|{success:false}},v:unknown):T{const r=schema.safeParse(v);if(!r.success)throw invalid();return r.data}
const noStore:RequestHandler=(_req,res,next)=>{res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');next()}
const json:RequestHandler=(req,_res,next)=>{if(!req.is('application/json'))throw new AuthError(415,'UNSUPPORTED_MEDIA_TYPE','Expected application/json');next()}
const body=express.json({limit:'16kb'})
function actor(res:Response,role:'ADMIN'|'PSYCHOLOGIST'){const a=role==='ADMIN'?res.locals.admin:res.locals.user;if(a?.role!==role)throw new AuthError(401,'UNAUTHENTICATED','Authentication required');return a.id as string}
function expected(role:'ADMIN'|'PSYCHOLOGIST'):RequestHandler{return(req,res,next)=>{const id=assignmentId.safeParse(req.get(role==='ADMIN'?'X-Expected-Admin-Id':'X-Expected-Psychologist-Id'));if(!id.success||id.data!==actor(res,role))throw new AuthError(409,'SESSION_CHANGED','Session changed');next()}}
function protectedRouter(role:'ADMIN'|'PSYCHOLOGIST'){
 const router=Router();router.use(noStore,requireSameOrigin,cookieParser())
 if(role==='ADMIN')router.use(requireAdminReadOnly,expected(role),requireAdmin,expected(role));else router.use(requirePsychologist,expected(role))
 router.use(rateLimit({windowMs:60000,limit:120,standardHeaders:true,legacyHeaders:false,keyGenerator:(_req,res)=>role+':'+actor(res,role),handler:(_req,res)=>res.status(429).json({error:{code:'RATE_LIMITED',message:'Too many requests'}})}))
 return router
}
function query(url:string,allowStatus:boolean,allowSearch=true){const at=url.indexOf('?'),values:Record<string,unknown>={page:1,limit:20};const seen=new Set<string>()
 for(const [key,value] of new URLSearchParams(at<0?'':url.slice(at+1))){if(seen.has(key)||!['page','limit',...(allowSearch?['search']:[]),...(allowStatus?['status']:[])].includes(key))throw invalid();seen.add(key)
  if(key==='page'||key==='limit'){if(!/^[1-9][0-9]*$/.test(value))throw invalid();values[key]=Number(value)}else values[key]=value}
 return parse(catalogQuery,values)
}
function noQuery(url:string){if(url.includes('?'))throw invalid()}
export function createAdminExternalCatalogRouter(run:ExternalCatalogRunner=actual){
 const router=protectedRouter('ADMIN'),owner=(r:Response)=>actor(r,'ADMIN')
 router.get('/',async(req,res)=>res.json(await run(s=>s.listAdmin(req.cookies?.[adminCookie],owner(res),query(req.originalUrl,true)))))
 router.get('/blocks',async(req,res)=>res.json(await run(s=>s.listBlocks(req.cookies?.[adminCookie],owner(res),query(req.originalUrl,false)))))
 router.post('/blocks',json,body,async(req,res)=>{noQuery(req.originalUrl);res.status(201).json(await run(s=>s.block(req.cookies?.[adminCookie],owner(res),parse(block,req.body))))})
 router.post<{id:string}>('/blocks/:id/release',json,body,async(req,res)=>{noQuery(req.originalUrl);res.json(await run(s=>s.release(req.cookies?.[adminCookie],owner(res),parse(assignmentId,req.params.id),parse(release,req.body))))})
 router.post('/drafts',json,body,async(req,res)=>{noQuery(req.originalUrl);res.status(201).json(await run(s=>s.createDraft(req.cookies?.[adminCookie],owner(res),parse(createDraft,req.body))))})
 router.get<{id:string}>('/:id/draft',async(req,res)=>{noQuery(req.originalUrl);res.json(await run(s=>s.getDraft(req.cookies?.[adminCookie],owner(res),parse(assignmentId,req.params.id))))})
 router.patch<{id:string}>('/:id/draft',json,body,async(req,res)=>{noQuery(req.originalUrl);res.json(await run(s=>s.patchDraft(req.cookies?.[adminCookie],owner(res),parse(assignmentId,req.params.id),parse(patchDraft,req.body))))})
 router.post<{id:string}>('/:id/draft',json,body,async(req,res)=>{noQuery(req.originalUrl);res.status(201).json(await run(s=>s.startDraft(req.cookies?.[adminCookie],owner(res),parse(assignmentId,req.params.id),parse(startDraft,req.body))))})
 router.post<{id:string}>('/:id/publish',json,body,async(req,res)=>{noQuery(req.originalUrl);res.json(await run(s=>s.publish(req.cookies?.[adminCookie],owner(res),parse(assignmentId,req.params.id),parse(publish,req.body))))})
 router.post<{id:string}>('/:id/archive',json,body,async(req,res)=>{noQuery(req.originalUrl);res.json(await run(s=>s.archive(req.cookies?.[adminCookie],owner(res),parse(assignmentId,req.params.id),parse(archive,req.body))))})
 return router
}
export function createPsychExternalCatalogRouter(run:ExternalCatalogRunner=actual){
 const router=protectedRouter('PSYCHOLOGIST'),owner=(r:Response)=>actor(r,'PSYCHOLOGIST')
 router.get('/',async(req,res)=>res.json(await run(s=>s.listPsych(req.cookies?.pf_session,owner(res),query(req.originalUrl,false)))))
 router.get<{versionId:string}>('/versions/:versionId',async(req,res)=>{noQuery(req.originalUrl);res.json(await run(s=>s.versionPsych(req.cookies?.pf_session,owner(res),parse(assignmentId,req.params.versionId))))})
 return router
}
export function createSavedTestsRouter(run:ExternalCatalogRunner=actual){
 const router=protectedRouter('PSYCHOLOGIST'),owner=(r:Response)=>actor(r,'PSYCHOLOGIST'),kind=z.enum(['BUILT_IN','EXTERNAL'])
 router.get('/',async(req,res)=>res.json(await run(s=>s.listFavorites(req.cookies?.pf_session,owner(res),query(req.originalUrl,false,false)))))
 const explicitEmpty=express.json({limit:'1kb',verify(_req,_res,buffer,encoding){if(encoding!=='utf-8'||!buffer.toString('utf8').trim().startsWith('{'))throw invalid()}})
 router.put<{kind:string;id:string}>('/:kind/:id',json,explicitEmpty,async(req,res)=>{noQuery(req.originalUrl);parse(z.strictObject({}),req.body);res.json(await run(s=>s.saveFavorite(req.cookies?.pf_session,owner(res),parse(kind,req.params.kind),parse(assignmentId,req.params.id))))})
 router.delete<{kind:string;id:string}>('/:kind/:id',async(req,res)=>{noQuery(req.originalUrl);if(req.get('Transfer-Encoding')||Number(req.get('Content-Length')??0)!==0)throw invalid();res.json(await run(s=>s.removeFavorite(req.cookies?.pf_session,owner(res),parse(kind,req.params.kind),parse(assignmentId,req.params.id))))})
 return router
}
