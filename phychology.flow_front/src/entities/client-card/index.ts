import { z } from 'zod'
import { queryOptions } from '@tanstack/react-query'
import { ProtocolError,request } from '../../shared/api/http.ts'
import { decode } from '../../shared/api/validation.ts'

const uuid=z.uuid()
export const CLIENT_CARD_LIMIT=20
export const INVITE_TOKEN=/^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/
const code=z.string().regex(/^[0-9A-HJKMNP-TV-Z]{12}$/)
const title=z.string().min(1).max(200).refine(s=>s===s.trim()&&!s.includes('\u0000'))
const timestamp=z.iso.datetime()
const invitationSchema=z.strictObject({
 id:uuid,status:z.enum(['ACTIVE','REVOKED','EXPIRED','CONSUMED']),createdAt:timestamp,expiresAt:timestamp,revokedAt:timestamp.nullable(),consumedAt:timestamp.nullable(),
}).refine(i=>Date.parse(i.expiresAt)>Date.parse(i.createdAt)&&(i.status==='REVOKED'?i.revokedAt!==null:i.revokedAt===null)&&(i.status==='CONSUMED'?i.consumedAt!==null:i.consumedAt===null))
const cardSchema=z.strictObject({
 id:uuid,number:z.int().positive(),createdAt:timestamp,protocolVersionId:uuid,protocolVersionNumber:z.int().positive(),
 protocolTitle:title,stageId:uuid,stageTitle:title,pseudonym:z.string().min(1).max(60).refine(s=>s===s.trim()&&!/[\p{Cc}\p{Cf}]/u.test(s)).nullable(),invitation:invitationSchema,
}).refine(c=>(c.invitation.status==='CONSUMED')===(c.pseudonym!==null))
export type ClientCard=z.infer<typeof cardSchema>
const pageSchema=z.strictObject({items:z.array(cardSchema),page:z.int().min(1).max(10000),limit:z.int().min(1).max(50),total:z.int().nonnegative()})
 .refine(p=>p.items.length<=p.limit&&(p.items.length===0||p.total>=(p.page-1)*p.limit+p.items.length)&&new Set(p.items.map(c=>c.id)).size===p.items.length)
const cardEnvelope=z.strictObject({card:cardSchema})
const issueEnvelope=z.strictObject({card:cardSchema,credentials:z.strictObject({link:z.string().min(1).max(2048),code})})
export type IssuedCard=z.infer<typeof issueEnvelope>

export const createCardInputSchema=z.strictObject({protocolVersionId:uuid,stageId:uuid,clientRequestId:uuid})
export type CreateCardInput=z.infer<typeof createCardInputSchema>
const base='/psychologist/client-cards'
const headers=(actorId:string)=>({'X-Expected-Psychologist-Id':uuid.parse(actorId)})
const endpoint=(actorId:string,path:string,options:RequestInit={})=>request(base+path,{...options,headers:headers(actorId)})
const body=(input:unknown)=>({method:'POST',body:JSON.stringify(input)})
export function validInviteLink(link:string,origin:string){
 try{
  const u=new URL(link)
  const loopback=u.hostname==='localhost'||u.hostname==='127.0.0.1'||u.hostname==='[::1]'
  return u.origin===origin&&(u.protocol==='https:'||u.protocol==='http:'&&loopback)&&u.pathname==='/invite'&&!u.search&&!link.split('#',1)[0].includes('?')&&!u.username&&!u.password&&INVITE_TOKEN.test(u.hash.slice(1))&&u.href===link
 }catch{return false}
}
function decodeIssue(data:unknown,origin:string):IssuedCard{
 const result=decode(issueEnvelope,data)
 if(result.card.invitation.status!=='ACTIVE'||!validInviteLink(result.credentials.link,origin))throw new ProtocolError()
 return result
}
export async function getClientCards(actorId:string,page:number,signal?:AbortSignal){
 const params=new URLSearchParams({page:String(page),limit:String(CLIENT_CARD_LIMIT)})
 const result=decode(pageSchema,await endpoint(actorId,'?'+params,{signal}))
 if(result.page!==page||result.limit!==CLIENT_CARD_LIMIT)throw new ProtocolError()
 return result
}
export async function getClientCard(actorId:string,id:string,signal?:AbortSignal){
 const card=decode(cardEnvelope,await endpoint(actorId,'/'+uuid.parse(id),{signal})).card
 if(card.id!==id)throw new ProtocolError()
 return card
}
/** Direct caller-owned writes: responses contain one-time raw credentials, never use query/mutation cache. */
export async function createClientCard(actorId:string,input:CreateCardInput,origin:string){
 const checked=createCardInputSchema.parse(input)
 const issued=decodeIssue(await endpoint(actorId,'',body(checked)),origin)
 if(issued.card.protocolVersionId!==checked.protocolVersionId||issued.card.stageId!==checked.stageId)throw new ProtocolError()
 return issued
}
export async function revokeInvitation(actorId:string,cardId:string,expectedInvitationId:string){
 const card=decode(cardEnvelope,await endpoint(actorId,'/'+uuid.parse(cardId)+'/invitations/revoke',body({expectedInvitationId:uuid.parse(expectedInvitationId)}))).card
 if(card.id!==cardId||card.invitation.id!==expectedInvitationId||card.invitation.status!=='REVOKED')throw new ProtocolError()
 return card
}
export async function reissueInvitation(actorId:string,cardId:string,expectedInvitationId:string,origin:string){
 const result=decodeIssue(await endpoint(actorId,'/'+uuid.parse(cardId)+'/invitations/reissue',body({expectedInvitationId:uuid.parse(expectedInvitationId)})),origin)
 if(result.card.id!==cardId||result.card.invitation.id===expectedInvitationId)throw new ProtocolError()
 return result
}
export const clientCardsKey=(actorId:string)=>['psychologist','client-cards',actorId] as const
export const clientCardsOptions=(actorId:string,page:number,epoch=0)=>queryOptions({
 queryKey:[...clientCardsKey(actorId),'page',page,epoch],
 queryFn:({signal})=>getClientCards(actorId,page,signal),
 retry:false,gcTime:0,staleTime:0,refetchOnMount:'always',refetchOnWindowFocus:false,networkMode:'always',
})

export type PreviewState='available'|'unavailable'
/** Neutral capability check; no cookie, URL token, redirections, patient records or persisted state. */
export async function checkInvitePreview(token:string,signal?:AbortSignal):Promise<PreviewState>{
 if(!INVITE_TOKEN.test(token))return 'unavailable'
 try{
  const result=await fetch('/api/v1/client-invitations/preview',{
   method:'GET',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',redirect:'error',
   headers:{Accept:'application/json','X-Invitation-Token':token},signal,
  })
  if(!result.ok)return 'unavailable'
  const preview=decode(z.strictObject({status:z.literal('AVAILABLE')}),await result.json())
  return preview.status==='AVAILABLE'?'available':'unavailable'
 }catch{return 'unavailable'}
}
