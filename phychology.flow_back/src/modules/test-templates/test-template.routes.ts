import cookieParser from 'cookie-parser'
import {rateLimit} from 'express-rate-limit'
import express,{Router,type RequestHandler,type Response} from 'express'
import {pool} from '../../db/pool.js'
import {requirePsychologist} from '../auth/auth.controller.js'
import {requireAdmin,requireAdminReadOnly} from '../admin/admin.middleware.js'
import {AuthError} from '../auth/auth.errors.js'
import {requireSameOrigin} from '../auth/request-origin.js'
import {TemplateError,withTestTemplateTransaction,type TestTemplateActor,type TestTemplateRepository} from './test-template.repository.js'
import {templateIdSchema,pageSchema,draftSaveSchema,draftDeleteSchema,reviewedImportSchema,expectedVersionSchema,publishDraftSchema,scoringPreviewSchema,copyPolicySchema,emptySchema,externalLinkSchema} from './test-template.schemas.js'

export type CatalogTransactionRunner=<T>(work:(repo:TestTemplateRepository)=>Promise<T>)=>Promise<T>
const actualTransaction:CatalogTransactionRunner=work=>withTestTemplateTransaction(pool,work)
type Role=TestTemplateActor['role']
const noStore:RequestHandler=(_req,res,next)=>{res.setHeader('Cache-Control','no-store');next()}
const requireJson:RequestHandler=(req,_res,next)=>{
  if(!req.is('application/json')){next(new AuthError(415,'UNSUPPORTED_MEDIA_TYPE','Ожидается application/json'));return}
  next()
}
const json=express.json({limit:'256kb'})
const validationError=()=>new AuthError(422,'VALIDATION_ERROR','Проверьте поля запроса')

function validated<T>(schema:{safeParse(value:unknown):{success:true;data:T}|{success:false}},value:unknown):T {
  const parsed=schema.safeParse(value)
  if(!parsed.success)throw validationError()
  return parsed.data
}
function pageQuery(url:string){
  const at=url.indexOf('?')
  const values:Record<string,number>={page:1,limit:20}
  const seen=new Set<string>()
  for(const [key,value] of new URLSearchParams(at<0?'':url.slice(at+1))){
    if(!['page','limit'].includes(key)||seen.has(key)||!(/^[1-9][0-9]*$/).test(value))throw validationError()
    seen.add(key);values[key]=Number(value)
  }
  return validated(pageSchema,values)
}
function actorOf(role:Role,res:Response):TestTemplateActor{
  const actor=role==='ADMIN'?res.locals.admin:res.locals.user
  if(!actor||actor.role!==role)throw new AuthError(401,'UNAUTHENTICATED','Необходимо войти')
  return {role,id:actor.id}
}
function expectedActor(role:Role):RequestHandler{
  return (req,res,next)=>{
    const actual=actorOf(role,res)
    const header=role==='ADMIN'?'X-Expected-Admin-Id':'X-Expected-Psychologist-Id'
    const expected=templateIdSchema.safeParse(req.get(header))
    if(!expected.success||expected.data!==actual.id){next(new AuthError(409,'SESSION_CHANGED','Сессия изменилась. Обновите кабинет'));return}
    next()
  }
}
function protectedRouter(role:Role){
  const router=Router()
  router.use(noStore,requireSameOrigin,cookieParser())
  if(role==='ADMIN'){
    // Check the stale-account precondition before renewing admin activity.
    router.use(requireAdminReadOnly,expectedActor(role),requireAdmin,expectedActor(role))
  }else router.use(requirePsychologist,expectedActor(role))
  // Local in-memory per-actor write throttling; shared store is required for multiple server instances.
  router.use(rateLimit({
    windowMs:60_000,limit:120,standardHeaders:true,legacyHeaders:false,
    skip:req=>['GET','HEAD','OPTIONS'].includes(req.method),
    keyGenerator:(_req,res)=>role+':'+actorOf(role,res).id,
    handler:(_req,res)=>{res.status(429).json({error:{code:'RATE_LIMITED',message:'Слишком много запросов. Попробуйте позже'}})},
  }))
  return router
}
async function operation<T>(run:CatalogTransactionRunner,work:(repo:TestTemplateRepository)=>Promise<T>):Promise<T>{
  try{return await run(work)}catch(error){
    if(!(error instanceof TemplateError))throw error
    switch(error.code){
      case 'INVALID_INPUT':throw validationError()
      case 'FORBIDDEN':throw new AuthError(403,'FORBIDDEN','Доступ запрещён')
      case 'NOT_FOUND':throw new AuthError(404,'NOT_FOUND','Запись не найдена')
      case 'DRAFT_EXISTS':throw new AuthError(409,'DRAFT_EXISTS','Черновик уже существует')
      case 'DRAFT_CONFLICT':throw new AuthError(409,'DRAFT_CONFLICT','Черновик уже изменён. Загрузите текущую ревизию')
      case 'SCORING_COPY_CONFIRMATION_REQUIRED':throw new AuthError(409,'SCORING_COPY_CONFIRMATION_REQUIRED','Подтвердите разрешение копирования правил подсчёта')
      case 'VERSION_CONFLICT':throw new AuthError(409,'VERSION_CONFLICT','Опубликована новая версия. Обновите список')
    }
  }
}

function scoped(run:CatalogTransactionRunner,token:unknown,actor:TestTemplateActor):CatalogTransactionRunner{return work=>run(async repo=>{if(actor.role==='PSYCHOLOGIST')await repo.authorizePsych(token,actor.id);return work(repo)})}
export function createTestTemplateRouter(role:Role,run:CatalogTransactionRunner=actualTransaction){
  const router=protectedRouter(role)
  router.get('/',async(req,res)=>{
    const actor=actorOf(role,res),page=pageQuery(req.originalUrl)
    res.json(await operation(scoped(run,req.cookies?.pf_session,actor),repo=>repo.listPublished(actor,page)))
  })
  router.get('/versions/:versionId',async(req,res)=>{
    const actor=actorOf(role,res),id=validated(templateIdSchema,req.params.versionId)
    res.json({template:await operation(scoped(run,req.cookies?.pf_session,actor),repo=>repo.getPublished(actor,id))})
  })
  router.get('/drafts',async(req,res)=>{
    const actor=actorOf(role,res),page=pageQuery(req.originalUrl)
    res.json(await operation(scoped(run,req.cookies?.pf_session,actor),repo=>repo.listDrafts(actor,page)))
  })
  router.post('/import-reviewed',requireJson,json,async(req,res)=>{
    if(req.originalUrl.includes('?'))throw validationError()
    const actor=actorOf(role,res),input=validated(reviewedImportSchema,req.body)
    const result=await operation(scoped(run,req.cookies?.pf_session,actor),async repo=>{
      if(actor.role==='ADMIN')await repo.authorizeAdminDeletion(req.cookies?.pf_admin_session,actor.id)
      return repo.importReviewed(actor,input)
    })
    res.status(result.created?201:200).json(result.receipt)
  })
  router.post('/drafts',requireJson,json,async(req,res)=>{
    const actor=actorOf(role,res)
    let copyAllowed:boolean|undefined
    if(role==='ADMIN')copyAllowed=validated(copyPolicySchema,req.body).copyAllowed
    else validated(emptySchema,req.body)
    res.status(201).json({draft:await operation(scoped(run,req.cookies?.pf_session,actor),repo=>repo.createBlankDraft(actor,copyAllowed))})
  })
  router.post('/:templateId/draft',requireJson,json,async(req,res)=>{
    const actor=actorOf(role,res),id=validated(templateIdSchema,req.params.templateId)
    const {expectedVersionId}=validated(expectedVersionSchema,req.body)
    res.status(201).json({draft:await operation(scoped(run,req.cookies?.pf_session,actor),repo=>repo.startDraft(actor,id,expectedVersionId))})
  })
  router.get('/:templateId/draft',async(req,res)=>{
    const actor=actorOf(role,res),id=validated(templateIdSchema,req.params.templateId)
    res.json({draft:await operation(scoped(run,req.cookies?.pf_session,actor),repo=>repo.getDraft(actor,id))})
  })
  router.patch('/:templateId/draft',requireJson,json,async(req,res)=>{
    const actor=actorOf(role,res),id=validated(templateIdSchema,req.params.templateId)
    const body=validated(draftSaveSchema,req.body)
    res.json({draft:await operation(scoped(run,req.cookies?.pf_session,actor),repo=>repo.saveDraft(actor,id,body))})
  })
  router.delete('/:templateId/draft',requireJson,express.json({limit:'16kb'}),async(req,res)=>{
    if(req.originalUrl.includes('?'))throw validationError()
    const actor=actorOf(role,res),id=validated(templateIdSchema,req.params.templateId)
    const body=validated(draftDeleteSchema,req.body)
    res.json(await operation(scoped(run,req.cookies?.pf_session,actor),async repo=>{if(actor.role==="ADMIN")await repo.authorizeAdminDeletion(req.cookies?.pf_admin_session,actor.id);return repo.deleteDraft(actor,id,body)}))
  })
  router.post('/:templateId/draft/scoring-preview',requireJson,json,async(req,res)=>{
    const actor=actorOf(role,res),id=validated(templateIdSchema,req.params.templateId)
    const body=validated(scoringPreviewSchema,req.body)
    res.json(await operation(scoped(run,req.cookies?.pf_session,actor),repo=>repo.previewScoring(actor,id,body)))
  })
  router.post('/:templateId/draft/publish',requireJson,json,async(req,res)=>{
    const actor=actorOf(role,res),id=validated(templateIdSchema,req.params.templateId)
    const {expectedRevision,expectedBaseVersionId,confirmScoringCopyAllowed}=validated(publishDraftSchema,req.body)
    res.status(201).json({template:await operation(scoped(run,req.cookies?.pf_session,actor),repo=>repo.publishDraft(actor,id,expectedRevision,expectedBaseVersionId,confirmScoringCopyAllowed))})
  })
  if(role==='ADMIN'){
    router.patch('/:templateId/copy-policy',requireJson,json,async(req,res)=>{
      const actor=actorOf(role,res),id=validated(templateIdSchema,req.params.templateId)
      const {copyAllowed}=validated(copyPolicySchema,req.body)
      res.json(await operation(scoped(run,req.cookies?.pf_session,actor),repo=>repo.setCopyPolicy(actor,id,copyAllowed)))
    })
  }else{
    router.post('/versions/:versionId/copy',requireJson,json,async(req,res)=>{
      const actor=actorOf(role,res),id=validated(templateIdSchema,req.params.versionId)
      validated(emptySchema,req.body)
      res.status(201).json({draft:await operation(scoped(run,req.cookies?.pf_session,actor),repo=>repo.copySharedVersion(actor,id))})
    })
  }
  return router
}

export function createExternalTestLinkRouter(run:CatalogTransactionRunner=actualTransaction){
  const router=protectedRouter('PSYCHOLOGIST')
  router.get('/',async(req,res)=>{
    const actor=actorOf('PSYCHOLOGIST',res),page=pageQuery(req.originalUrl)
    res.json(await operation(scoped(run,req.cookies?.pf_session,actor),repo=>repo.listExternalLinks(actor,page)))
  })
  router.post('/',requireJson,json,async(req,res)=>{
    const actor=actorOf('PSYCHOLOGIST',res),body=validated(externalLinkSchema,req.body)
    res.status(201).json({link:await operation(scoped(run,req.cookies?.pf_session,actor),repo=>repo.createExternalLink(actor,body))})
  })
  return router
}
