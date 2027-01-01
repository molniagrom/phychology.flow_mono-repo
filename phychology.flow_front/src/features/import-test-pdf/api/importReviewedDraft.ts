import {z} from 'zod'
import {getTemplateDraft,draftContentSchema,type DraftContent,type DraftTemplate,type TemplateActor} from '@/entities/test-template'
import {ApiError,ProtocolError,request} from '@/shared/api/http'
import {decode} from '@/shared/api/validation'
const uuid=z.uuid()
const importedDraft=z.strictObject({...draftContentSchema.shape,templateId:uuid,scope:z.enum(['GLOBAL','PERSONAL']),sourceVersionId:z.null(),copyAllowed:z.literal(false),kind:z.literal('UNSCORED'),revision:z.literal(1),baseVersionId:z.null(),updatedAt:z.iso.datetime()}).refine(d=>!d.scoringPlan)
const receipt=z.discriminatedUnion('status',[
 z.strictObject({status:z.literal('CREATED'),templateId:uuid,draftRevision:z.literal(1),draft:importedDraft}),
 z.strictObject({status:z.literal('REPLAY'),templateId:uuid,draftRevision:z.literal(1),draft:z.null()}),
])
export type ReviewedRequest=Omit<DraftContent,'scoringPlan'>&{clientRequestId:string;confirmed:true}
export function sameImportedDraft(actor:TemplateActor,draft:DraftTemplate,request:ReviewedRequest,id:string,revision:number){
 return draft.templateId===id&&draft.revision===revision&&draft.baseVersionId===null&&draft.sourceVersionId===null&&draft.scope===(actor.role==='ADMIN'?'GLOBAL':'PERSONAL')&&draft.kind==='UNSCORED'&&!draft.copyAllowed&&!draft.scoringPlan&&draft.title===request.title&&draft.author===request.author&&draft.instructions===request.instructions&&JSON.stringify(draft.questions)===JSON.stringify(request.questions)
}
export async function importReviewedDraft(actor:TemplateActor,body:ReviewedRequest,signal:AbortSignal){
 const result=decode(receipt,await request('/'+actor.role.toLowerCase()+'/test-templates/import-reviewed',{method:'POST',body:JSON.stringify(body),headers:{[actor.role==='ADMIN'?'X-Expected-Admin-Id':'X-Expected-Psychologist-Id']:uuid.parse(actor.id)},signal,redirect:'error',referrerPolicy:'no-referrer'}))
 if(result.status==='CREATED'&&!sameImportedDraft(actor,result.draft,body,result.templateId,result.draftRevision))throw new ProtocolError()
 return result
}
export async function readImportedDraft(actor:TemplateActor,result:Awaited<ReturnType<typeof importReviewedDraft>>,body:ReviewedRequest,signal:AbortSignal){
 try{const draft=await getTemplateDraft(actor,result.templateId,signal);return sameImportedDraft(actor,draft,body,result.templateId,result.draftRevision)?draft:null}
 catch(error){if(error instanceof ApiError&&error.status===404)return null;throw error}
}



const actorProfile=z.object({id:z.uuid(),role:z.enum(['ADMIN','PSYCHOLOGIST'])})
export async function verifyImportActor(actor:TemplateActor,signal:AbortSignal){
 try{
  const admin=actor.role==='ADMIN',raw=await request(admin?'/admin/auth/me':'/auth/me',{signal,redirect:'error',referrerPolicy:'no-referrer'})
  const profile=admin?decode(z.object({admin:actorProfile}),raw).admin:decode(z.object({user:actorProfile}),raw).user
  return profile.id===actor.id&&profile.role===actor.role
 }catch(error){
  if(error instanceof ApiError&&(error.status===401||error.status===403||error.status===423||error.code==='SESSION_CHANGED'))return false
  throw error
 }
}
