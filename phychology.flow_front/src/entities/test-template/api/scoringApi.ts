import {z} from 'zod'
import {request} from '../../../shared/api/http.ts'
import {decode} from '../../../shared/api/validation.ts'
import {previewResultSchema,syntheticAnswersSchema,type SyntheticAnswer} from '../model/scoring.ts'
import type {TemplateActor} from '../index.ts'
export async function verifyTemplateActor(actor:TemplateActor,signal?:AbortSignal){
 const admin=actor.role==='ADMIN'
 try{
  const profile=z.object({id:z.uuid(),role:z.literal(actor.role)})
  const raw=await request(admin?'/admin/auth/me':'/auth/me',{signal,redirect:'error',referrerPolicy:'no-referrer'})
  return (admin?decode(z.object({admin:profile}),raw).admin:decode(z.object({user:profile}),raw).user).id===actor.id
 }catch{return false}
}
export async function previewScoring(actor:TemplateActor,templateId:string,expectedRevision:number,expectedBaseVersionId:string|null,answers:SyntheticAnswer[],signal?:AbortSignal){
 const uuid=z.uuid(),body=z.strictObject({expectedRevision:z.int().positive(),expectedBaseVersionId:uuid.nullable(),answers:syntheticAnswersSchema}).parse({expectedRevision,expectedBaseVersionId,answers})
 return decode(previewResultSchema,await request('/'+actor.role.toLowerCase()+'/test-templates/'+uuid.parse(templateId)+'/draft/scoring-preview',{method:'POST',body:JSON.stringify(body),headers:{[actor.role==='ADMIN'?'X-Expected-Admin-Id':'X-Expected-Psychologist-Id']:uuid.parse(actor.id)},signal,redirect:'error',referrerPolicy:'no-referrer'}))
}