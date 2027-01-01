import {z} from 'zod'
import {ApiError,ProtocolError,request} from '../../../shared/api/http.ts'
import {decode} from '../../../shared/api/validation.ts'
import {catalogId,catalogRevision,catalogContentSchema,catalogDraftSchema,adminCardSchema,catalogBlockSchema,publicCatalogVersionSchema,savedReferenceSchema,catalogPageSchema,CATALOG_LIMIT} from '../model/schemas.ts'
export type CatalogActor={id:string;role:'ADMIN'|'PSYCHOLOGIST'}
export type CatalogStatus='ALL'|'DRAFT'|'ACTIVE'|'ARCHIVED'
export type SavedKind='BUILT_IN'|'EXTERNAL'
export async function verifyCatalogActor(a:CatalogActor,signal?:AbortSignal){
 const profile=z.object({id:catalogId,role:z.literal(a.role)})
 const raw=await request(a.role==='ADMIN'?'/admin/auth/me':'/auth/me',{signal,redirect:'error',referrerPolicy:'no-referrer'})
 const actor=a.role==='ADMIN'?decode(z.object({admin:profile}),raw).admin:decode(z.object({user:profile}),raw).user
 if(actor.id!==a.id)throw new ApiError(409,'SESSION_CHANGED')
}
const admin=(a:CatalogActor)=>{if(a.role!=='ADMIN')throw new ProtocolError()}
const psych=(a:CatalogActor)=>{if(a.role!=='PSYCHOLOGIST')throw new ProtocolError()}
const endpoint=(a:CatalogActor,path:string,signal?:AbortSignal,init:RequestInit={})=>request('/'+a.role.toLowerCase()+path,{...init,signal,headers:{[a.role==='ADMIN'?'X-Expected-Admin-Id':'X-Expected-Psychologist-Id']:catalogId.parse(a.id)},redirect:'error',referrerPolicy:'no-referrer'})
const pageQuery=(page:number,extra:Record<string,string>={})=>'?'+new URLSearchParams({page:String(z.int().min(1).max(10000).parse(page)),limit:String(CATALOG_LIMIT),...extra})
async function pageOf<T extends z.ZodType>(a:CatalogActor,path:string,page:number,item:T,key:(value:z.infer<T>)=>string,extra:Record<string,string>={},signal?:AbortSignal){
 const result=decode(catalogPageSchema(item),await endpoint(a,path+pageQuery(page,extra),signal))
 if(result.page!==page||result.limit!==CATALOG_LIMIT||new Set(result.items.map(key)).size!==result.items.length)throw new ProtocolError()
 return result
}
const base='/external-test-catalog'
export const getAdminCatalog=(a:CatalogActor,page:number,status:CatalogStatus,search:string,signal?:AbortSignal)=>{admin(a);return pageOf(a,base,page,adminCardSchema,x=>x.id,{status,...(search?{search:z.string().max(200).parse(search)}:{})},signal)}
export const getPsychCatalog=(a:CatalogActor,page:number,search='',signal?:AbortSignal)=>{psych(a);return pageOf(a,base,page,publicCatalogVersionSchema,x=>x.id,search?{search:z.string().max(200).parse(search)}:{},signal)}
export async function getCatalogVersion(a:CatalogActor,versionId:string,signal?:AbortSignal){
 psych(a);const result=decode(z.strictObject({item:publicCatalogVersionSchema}),await endpoint(a,base+'/versions/'+catalogId.parse(versionId),signal)).item
 if(result.versionId!==versionId)throw new ProtocolError();return result
}
export async function getCatalogDraft(a:CatalogActor,id:string,signal?:AbortSignal){admin(a);const result=decode(z.strictObject({draft:catalogDraftSchema}),await endpoint(a,base+'/'+catalogId.parse(id)+'/draft',signal)).draft;if(result.id!==id)throw new ProtocolError();return result}
const key={clientRequestId:catalogId},expectedRevision=catalogRevision.max(2147483646)
const createSchema=catalogContentSchema.extend(key),patchSchema=createSchema.extend({expectedRevision,expectedBaseVersionId:catalogId.nullable()})
const startSchema=z.strictObject({...key,expectedVersionId:catalogId})
const publishSchema=z.strictObject({...key,expectedRevision,expectedBaseVersionId:catalogId.nullable()})
const archiveSchema=z.strictObject({...key,expectedRevision})
const blockSchema=z.strictObject({...key,url:catalogContentSchema.shape.url,reason:z.string().trim().min(1).max(200).refine(s=>!/[\p{Cc}\p{Cf}]/u.test(s))})
export type CatalogMutation=
 |{kind:'CREATE';input:z.input<typeof createSchema>}
 |{kind:'PATCH';id:string;input:z.input<typeof patchSchema>}
 |{kind:'START';id:string;input:z.input<typeof startSchema>}
 |{kind:'PUBLISH';id:string;input:z.input<typeof publishSchema>}
 |{kind:'ARCHIVE';id:string;input:z.input<typeof archiveSchema>}
 |{kind:'BLOCK';input:z.input<typeof blockSchema>}
 |{kind:'RELEASE';id:string;input:z.input<typeof archiveSchema>}
export async function mutateCatalog(a:CatalogActor,op:CatalogMutation,signal?:AbortSignal){
 admin(a)
 const id='id' in op?catalogId.parse(op.id):null
 const path=op.kind==='CREATE'?base+'/drafts':op.kind==='BLOCK'?base+'/blocks':op.kind==='RELEASE'?base+'/blocks/'+id+'/release':base+'/'+id+(op.kind==='PUBLISH'?'/publish':op.kind==='ARCHIVE'?'/archive':'/draft')
 const body=op.kind==='CREATE'?createSchema.parse(op.input):op.kind==='PATCH'?patchSchema.parse(op.input):op.kind==='START'?startSchema.parse(op.input):op.kind==='PUBLISH'?publishSchema.parse(op.input):op.kind==='BLOCK'?blockSchema.parse(op.input):archiveSchema.parse(op.input)
 const raw=await endpoint(a,path,signal,{method:op.kind==='PATCH'?'PATCH':'POST',body:JSON.stringify(body)})
 if(op.kind==='BLOCK'||op.kind==='RELEASE'){
  const block=decode(z.strictObject({block:catalogBlockSchema}),raw).block
  if(op.kind==='BLOCK'&&(block.url!==blockSchema.parse(op.input).url||block.reason!==blockSchema.parse(op.input).reason||block.revision!==1||block.releasedAt!==null)||op.kind==='RELEASE'&&(block.id!==id||block.revision!==op.input.expectedRevision+1||block.releasedAt===null))throw new ProtocolError()
  return {kind:'block' as const,block}
 }
 if(op.kind==='PUBLISH'||op.kind==='ARCHIVE'){
  const card=decode(z.strictObject({card:adminCardSchema}),raw).card
  if(card.id!==id||op.kind==='PUBLISH'&&(card.status!=='ACTIVE'||card.hasDraft||!card.version||card.currentVersionId===op.input.expectedBaseVersionId)||op.kind==='ARCHIVE'&&(card.status!=='ARCHIVED'||card.revision!==op.input.expectedRevision+1))throw new ProtocolError()
  return {kind:'card' as const,card}
 }
 const draft=decode(z.strictObject({draft:catalogDraftSchema}),raw).draft
 if(id!==null&&draft.id!==id)throw new ProtocolError()
 if(op.kind==='START'&&(draft.baseVersionId!==op.input.expectedVersionId||draft.revision!==1)||op.kind==='CREATE'&&(draft.baseVersionId!==null||draft.revision!==1)||op.kind==='PATCH'&&(draft.baseVersionId!==op.input.expectedBaseVersionId||draft.revision!==op.input.expectedRevision+1))throw new ProtocolError()
 if(op.kind==='CREATE'||op.kind==='PATCH'){const expected=catalogContentSchema.parse({title:op.input.title,url:op.input.url,sourceNote:op.input.sourceNote});if(draft.title!==expected.title||draft.url!==expected.url||draft.sourceNote!==expected.sourceNote)throw new ProtocolError()}
 return {kind:'draft' as const,draft}
}
export const getCatalogBlocks=(a:CatalogActor,page:number,signal?:AbortSignal)=>{admin(a);return pageOf(a,base+'/blocks',page,catalogBlockSchema,x=>x.id,{},signal)}
export const getSavedTests=(a:CatalogActor,page:number,signal?:AbortSignal)=>{psych(a);return pageOf(a,'/saved-tests',page,savedReferenceSchema,x=>x.kind+':'+x.id,{},signal)}
export async function changeSavedTest(a:CatalogActor,kind:SavedKind,id:string,save:boolean,signal?:AbortSignal){
 psych(a);const raw=await endpoint(a,'/saved-tests/'+z.enum(['BUILT_IN','EXTERNAL']).parse(kind)+'/'+catalogId.parse(id),signal,{method:save?'PUT':'DELETE',...(save?{body:'{}'}:{})})
 const value=decode(z.strictObject({saved:z.boolean()}),raw)
 if(value.saved!==save)throw new ProtocolError();return value
}
