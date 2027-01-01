import {z} from 'zod'
import {ApiError,ProtocolError} from '../../shared/api/http.ts'
import {decode} from '../../shared/api/validation.ts'
import {INVITE_TOKEN} from '../client-card/index.ts'

export const loginSchema=z.string().regex(/^CL-[0-9A-HJKMNP-TV-Z]{16}$/)
export const recoverySchema=z.string().regex(/^[A-Za-z0-9_-]{21}[AQgw]$/)
export const invitationCodeSchema=z.string().regex(/^[0-9A-HJKMNP-TV-Z]{12}$/)
export const pseudonymSchema=z.string().transform(s=>s.trim()).pipe(z.string().min(1).max(60).refine(s=>!/[\p{Cc}\p{Cf}]/u.test(s)))
export const passwordSchema=z.string().min(15).max(128).refine(s=>new TextEncoder().encode(s).length<=512&&!s.includes('\u0000'))
const uuid=z.uuid(),timestamp=z.iso.datetime()
const clientSchema=z.strictObject({id:uuid,role:z.literal('CLIENT'),login:loginSchema,credentialVersion:z.int().positive().max(2147483647)})
const membershipSchema=z.strictObject({id:uuid,cardId:uuid,pseudonym:z.string().min(1).max(60).refine(s=>s===s.trim()&&!/[\p{Cc}\p{Cf}]/u.test(s)),joinedAt:timestamp})
const sessionSchema=z.strictObject({client:clientSchema,memberships:z.array(membershipSchema)}).refine(s=>new Set(s.memberships.map(m=>m.id)).size===s.memberships.length&&new Set(s.memberships.map(m=>m.cardId)).size===s.memberships.length)
const prepareSchema=z.strictObject({setupToken:z.string().regex(INVITE_TOKEN),login:loginSchema,recoveryCode:recoverySchema,expiresAt:timestamp})
const recoveryEnvelope=z.strictObject({recoveryCode:recoverySchema})
export type ClientSession=z.infer<typeof sessionSchema>
export type PreparedClient=z.infer<typeof prepareSchema>
export const clientLoginInput=z.strictObject({login:loginSchema,password:passwordSchema})
export const acceptNewInput=z.strictObject({code:invitationCodeSchema,setupToken:z.string().regex(INVITE_TOKEN),pseudonym:pseudonymSchema,password:passwordSchema})
export const acceptExistingInput=z.strictObject({code:invitationCodeSchema,pseudonym:pseudonymSchema})
export const recoverInput=z.strictObject({login:loginSchema,recoveryCode:recoverySchema,newPassword:passwordSchema})
export const rotateInput=z.strictObject({password:passwordSchema,expectedCredentialVersion:z.int().positive().max(2147483647)})
const tokenHeaders=(token:string)=>({'X-Invitation-Token':z.string().regex(INVITE_TOKEN).parse(token)})
const actorHeaders=(actorId:string)=>({'X-Expected-Client-Id':uuid.parse(actorId)})
type Options={body?:unknown;headers?:Record<string,string>;signal?:AbortSignal;omit?:boolean;method?:'PATCH'}
// The client endpoints belong to this SPA's origin. No redirect, query secrets, external base URL,
// retry, persistent storage, or secret-bearing query/mutation cache.
async function clientRequest(path:string,{body,headers,signal,omit,method}:Options={}){
 const h=new Headers(headers);h.set('Accept','application/json')
 if(body!==undefined)h.set('Content-Type','application/json')
 const response=await fetch('/api/v1/client'+path,{method:method??(body===undefined?'GET':'POST'),headers:h,body:body===undefined?undefined:JSON.stringify(body),credentials:omit?'omit':'include',cache:'no-store',referrerPolicy:'no-referrer',redirect:'error',signal})
 if(!response.ok){
  let code='HTTP_ERROR'
  const fields:Record<string,string>={}
  try{
   const data=await response.json() as {error?:{code?:unknown;fields?:unknown}}
   if(typeof data?.error?.code==='string'&&['INVITATION_UNAVAILABLE','INVALID_CREDENTIALS','SESSION_CHANGED','CREDENTIALS_CHANGED','ASSIGNMENT_NOT_OPEN','ASSIGNMENT_FINISHED','ATTEMPT_CONFLICT','ATTEMPT_INCOMPLETE','INTAKE_CONFLICT','INTAKE_INCOMPLETE','OCCURRENCE_NOT_CURRENT','OCCURRENCE_PAUSED'].includes(data.error.code))code=data.error.code
   if(code==='ATTEMPT_INCOMPLETE'&&data.error?.fields&&typeof data.error.fields==='object'&&!Array.isArray(data.error.fields)){
    const entries=Object.entries(data.error.fields)
    if(entries.length<=60&&entries.every(([key,value])=>uuid.safeParse(key).success&&value==='REQUIRED'))for(const [key] of entries)fields[key]='REQUIRED'
   }
  }catch{/* never retain response body */}
  throw new ApiError(response.status,code,fields)
 }
 if(response.status===204)return undefined
 try{return await response.json() as unknown}catch{throw new ProtocolError()}
}
export async function prepareClient(token:string,code:string,signal?:AbortSignal){
 return decode(prepareSchema,await clientRequest('/invitations/prepare',{headers:tokenHeaders(token),body:{code:invitationCodeSchema.parse(code)},omit:true,signal}))
}
export async function acceptNewClient(token:string,input:z.input<typeof acceptNewInput>,signal?:AbortSignal){
 return decode(sessionSchema,await clientRequest('/invitations/accept-new',{headers:tokenHeaders(token),body:acceptNewInput.parse(input),signal}))
}
export async function acceptExistingClient(token:string,actorId:string,input:z.input<typeof acceptExistingInput>,signal?:AbortSignal){
 const session=decode(sessionSchema,await clientRequest('/invitations/accept-existing',{headers:{...tokenHeaders(token),...actorHeaders(actorId)},body:acceptExistingInput.parse(input),signal}))
 if(session.client.id!==actorId)throw new ProtocolError()
 return session
}
export async function loginClient(input:z.input<typeof clientLoginInput>,signal?:AbortSignal){
 const checked=clientLoginInput.parse(input)
 const session=decode(sessionSchema,await clientRequest('/auth/login',{body:checked,signal}))
 if(session.client.login!==checked.login)throw new ProtocolError()
 return session
}
export async function getClientSession(signal?:AbortSignal){
 try{return decode(sessionSchema,await clientRequest('/auth/me',{signal}))}
 catch(error){if(error instanceof ApiError&&error.status===401)return null;throw error}
}
export async function logoutClient(actorId:string,signal?:AbortSignal){
 const result=await clientRequest('/auth/logout',{headers:actorHeaders(actorId),body:{},signal})
 if(result!==undefined)throw new ProtocolError()
}
export async function recoverClient(input:z.input<typeof recoverInput>,signal?:AbortSignal){
 return decode(recoveryEnvelope,await clientRequest('/auth/recover',{body:recoverInput.parse(input),signal}))
}
export async function rotateRecovery(actorId:string,input:z.input<typeof rotateInput>,signal?:AbortSignal){
 return decode(recoveryEnvelope,await clientRequest('/auth/recovery/rotate',{headers:actorHeaders(actorId),body:rotateInput.parse(input),signal}))
}

/** Client-owned assignment reads use the same fixed-origin authenticated transport. */
export function clientPrivateRead(actorId:string,path:string,signal?:AbortSignal){
 if(!/^\/memberships\/[0-9a-f-]+\/assignments(?:\/[0-9a-f-]+|\?page=\d+&limit=\d+)$/.test(path))throw new ProtocolError()
 return clientRequest(path,{headers:actorHeaders(actorId),signal})
}
/** The only client attempt transport: exact owned ids and methods, no arbitrary URL or persisted body. */
export function clientAttemptTransport(actorId:string,membershipId:string,assignmentId:string,operation:'read'|'start'|'save'|'submit'|'result',body?:unknown,signal?:AbortSignal,occurrenceId?:string){
 const path='/memberships/'+uuid.parse(membershipId)+'/assignments/'+uuid.parse(assignmentId)+(occurrenceId!==undefined?'/occurrences/'+uuid.parse(occurrenceId):'')+'/attempt'
 const headers=actorHeaders(actorId)
 if(operation==='result')return clientRequest(path+'/result',{headers,signal})
 if(operation==='read')return clientRequest(path,{headers,signal})
 if(operation==='start')return clientRequest(path,{headers,signal,body:{}})
 if(operation==='save')return clientRequest(path,{headers,signal,body,method:'PATCH'})
 return clientRequest(path+'/submit',{headers,signal,body})
}
/** Exact recurring occurrence metadata/content paths; no arbitrary client URL. */
export function clientOccurrenceRead(actorId:string,membershipId:string,assignmentId:string,occurrenceId?:string,signal?:AbortSignal){
 const path='/memberships/'+uuid.parse(membershipId)+'/assignments/'+uuid.parse(assignmentId)+'/occurrences'+(occurrenceId?'/'+uuid.parse(occurrenceId):'')
 return clientRequest(path,{headers:actorHeaders(actorId),signal})
}

/** Exact client-owned read-only T0 page. No arbitrary URL or persistent result cache. */
export function clientResultHistoryRead(actorId:string,membershipId:string,page:number,limit:number,signal?:AbortSignal){
 const query=new URLSearchParams({page:String(z.int().min(1).max(10000).parse(page)),limit:String(z.int().min(1).max(50).parse(limit))})
 return clientRequest('/memberships/'+uuid.parse(membershipId)+'/results?'+query,{headers:actorHeaders(actorId),signal})
}
export function clientResultTrendRead(actorId:string,membershipId:string,versionId:string,scaleId:string,limit:number,signal?:AbortSignal,methodKind?:'EXTERNAL'){
 const query=new URLSearchParams({versionId:uuid.parse(versionId),scaleId:uuid.parse(scaleId),limit:String(z.int().min(1).max(200).parse(limit)),...(methodKind?{methodKind}:{})})
 return clientRequest('/memberships/'+uuid.parse(membershipId)+'/results/trend?'+query,{headers:actorHeaders(actorId),signal})
}
/** Exact external assignment result path; no arbitrary URL or cached values. */
export function clientExternalResultTransport(actorId:string,membershipId:string,assignmentId:string,operation:'read'|'create'|'correct',body?:unknown,signal?:AbortSignal){
 const path='/memberships/'+uuid.parse(membershipId)+'/assignments/'+uuid.parse(assignmentId)+'/external-result'
 return clientRequest(path,{headers:actorHeaders(actorId),signal,...(operation==='read'?{}:operation==='create'?{body}:{body,method:'PATCH'})})
}
/** Exact membership-scoped intake only; no private body cache. */
export function clientIntakeTransport(actorId:string,membershipId:string,operation:'read'|'save'|'submit',body?:unknown,signal?:AbortSignal){
 const path='/memberships/'+uuid.parse(membershipId)+'/intake'+(operation==='submit'?'/submit':'')
 return clientRequest(path,{headers:actorHeaders(actorId),signal,...(operation==='read'?{}:operation==='save'?{body,method:'PATCH'}:{body})})
}