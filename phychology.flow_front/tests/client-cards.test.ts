import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {afterEach,test} from 'node:test'
import {QueryClient} from '@tanstack/react-query'
import {ApiError,ProtocolError} from '../src/shared/api/http.ts'
import {SESSION_KEY} from '../src/entities/session/model/session.ts'
import {ADMIN_SESSION_KEY} from '../src/entities/admin-session/index.ts'
import {clientCardsKey,createClientCard,getClientCards,getClientCard,revokeInvitation,reissueInvitation,validInviteLink,checkInvitePreview,createCardInputSchema,INVITE_TOKEN,type ClientCard} from '../src/entities/client-card/index.ts'
import {clearClientCardCache} from '../src/entities/client-card/clientCardCache.ts'

const actor=randomUUID(),other=randomUUID(),cardId=randomUUID(),invitationId=randomUUID(),nextInvitationId=randomUUID()
const protocolVersionId=randomUUID(),stageId=randomUUID(),clientRequestId=randomUUID()
const origin='https://flow.example.com',token='A'.repeat(43),link=origin+'/invite#'+token,code='0123456789AB'
const card:ClientCard={
 id:cardId,number:1,createdAt:'2026-12-30T10:00:00.000Z',protocolVersionId,protocolVersionNumber:1,protocolTitle:'Synthetic protocol',stageId,stageTitle:'Stage',pseudonym:null,
 invitation:{id:invitationId,status:'ACTIVE',createdAt:'2026-12-30T10:00:00.000Z',expiresAt:'2027-01-02T10:00:00.000Z',revokedAt:null,consumedAt:null},
}
const page={items:[card],page:1,limit:20,total:1}
const issued={card,credentials:{link,code}}
const input={protocolVersionId,stageId,clientRequestId}
const originalFetch=globalThis.fetch
afterEach(()=>{globalThis.fetch=originalFetch})
const response=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status})
test('canonical invite link is same-origin fragment only; exact URL and Crockford token constraints',()=>{
 assert.equal(INVITE_TOKEN.test(token),true)
 assert.equal(INVITE_TOKEN.test('A'.repeat(42)+'B'),false)
 assert.equal(validInviteLink(link,origin),true)
 for(const invalid of ['http://flow.example.com/invite#'+token,'https://different.example.com/invite#'+token,origin+'/invite?token='+token,origin+'/invite? #'+token,origin+'/invite#'+token+'=',origin+'/other#'+token,'https://person@flow.example.com/invite#'+token]){
  assert.equal(validInviteLink(invalid,origin),false,invalid)
 }
 assert.equal(validInviteLink('http://127.0.0.1:5173/invite#'+token,'http://127.0.0.1:5173'),true)
 assert.equal(createCardInputSchema.safeParse({...input,email:'fixture@example.test'}).success,false)
})
test('metadata DTO rejects secrets, pseudo or contact fields and wrong card response',async()=>{
 globalThis.fetch=async()=>response({...page,items:[{...card,credentials:{link,code}}]})
 await assert.rejects(getClientCards(actor,1),ProtocolError)
 globalThis.fetch=async()=>response({card:{...card,name:'Fake'}})
 await assert.rejects(getClientCard(actor,cardId),ProtocolError)
 globalThis.fetch=async()=>response({card:{...card,id:other}})
 await assert.rejects(getClientCard(actor,cardId),ProtocolError)
})
test('list/detail and direct issue/revoke/reissue use expected actor, explicit protocol stage and CAS ids',async()=>{
 const signal=new AbortController().signal
 const calls:Array<{url:string;init:RequestInit|undefined}>=[]
 globalThis.fetch=async(url,init)=>{
  assert.equal(new Headers(init?.headers).get('X-Expected-Psychologist-Id'),actor)
  assert.equal(init?.credentials,'include');assert.equal(init?.cache,'no-store')
  const path=String(url);calls.push({url:path,init})
  if(path.endsWith('/revoke'))return response({card:{...card,invitation:{...card.invitation,status:'REVOKED',revokedAt:card.createdAt}}})
  if(path.endsWith('/reissue'))return response({...issued,card:{...card,invitation:{...card.invitation,id:nextInvitationId}}},201)
  if(path.includes('?page='))return response(page)
  if(init?.method==='POST')return response(issued,201)
  return response({card})
 }
 await getClientCards(actor,1,signal);await getClientCard(actor,cardId,signal)
 assert.deepEqual(await createClientCard(actor,input,origin),issued)
 await revokeInvitation(actor,cardId,invitationId)
 const next=await reissueInvitation(actor,cardId,invitationId,origin)
 assert.equal(next.card.invitation.id,nextInvitationId)
 assert.deepEqual(calls.map(c=>c.url),['/api/v1/psychologist/client-cards?page=1&limit=20','/api/v1/psychologist/client-cards/'+cardId,
 '/api/v1/psychologist/client-cards','/api/v1/psychologist/client-cards/'+cardId+'/invitations/revoke','/api/v1/psychologist/client-cards/'+cardId+'/invitations/reissue'])
 assert.equal(calls[0].init?.signal,signal);assert.equal(calls[1].init?.signal,signal)
 assert.deepEqual(JSON.parse(String(calls[2].init?.body)),input)
 assert.deepEqual(JSON.parse(String(calls[3].init?.body)),{expectedInvitationId:invitationId})
 assert.deepEqual(JSON.parse(String(calls[4].init?.body)),{expectedInvitationId:invitationId})
})
test('ambiguous explicit replay uses same request id; duplicate/session/CAS conflicts never auto retry',async()=>{
 for(const reason of ['CARD_ALREADY_CREATED','SESSION_CHANGED']){
  let count=0
  globalThis.fetch=async(_url,init)=>{count++;assert.equal(JSON.parse(String(init?.body)).clientRequestId,clientRequestId);return response({error:{code:reason}},409)}
  await assert.rejects(createClientCard(actor,input,origin),e=>e instanceof ApiError&&e.status===409&&e.code===reason)
  assert.equal(count,1)
 }
 let count=0
 globalThis.fetch=async()=>{count++;return response({error:{code:'INVITATION_CHANGED'}},409)}
 await assert.rejects(reissueInvitation(actor,cardId,invitationId,origin),e=>e instanceof ApiError&&e.code==='INVITATION_CHANGED')
 assert.equal(count,1)
 globalThis.fetch=async()=>response({...issued,credentials:{link,code:'0123456789AI'}})
 await assert.rejects(createClientCard(actor,input,origin),ProtocolError)
})
test('preview checks canonical token via header only, no cookies/referrer/redirect or data disclosure',async()=>{
 const controller=new AbortController();let count=0
 globalThis.fetch=async(url,init)=>{
  count++;assert.equal(url,'/api/v1/client-invitations/preview')
  assert.equal(init?.credentials,'omit');assert.equal(init?.referrerPolicy,'no-referrer');assert.equal(init?.redirect,'error');assert.equal(init?.cache,'no-store')
  const headers=new Headers(init?.headers)
  assert.equal(headers.get('X-Invitation-Token'),token);assert.equal(headers.has('X-Expected-Psychologist-Id'),false)
  assert.equal(init?.signal,controller.signal)
  return response({status:'AVAILABLE'})
 }
 assert.equal(await checkInvitePreview(token,controller.signal),'available')
 assert.equal(await checkInvitePreview('invalid',controller.signal),'unavailable')
 assert.equal(count,1)
 globalThis.fetch=async()=>response({status:'AVAILABLE',cardId})
 assert.equal(await checkInvitePreview(token),'unavailable')
 globalThis.fetch=async()=>response({error:{code:'NOT_FOUND'}},404)
 assert.equal(await checkInvitePreview(token),'unavailable')
})
test('card cache cleanup aborts retired actor reads, keeps admin/protocol/template/current actor data',async()=>{
 const client=new QueryClient()
 const keys=[[...clientCardsKey(actor),'page'],[...clientCardsKey(other),'page'],['psychologist','protocols',actor],['psychologist','test-templates',actor],SESSION_KEY,ADMIN_SESSION_KEY]
 for(const key of keys)client.setQueryData(key,'metadata')
 const lateKey=[...clientCardsKey(actor),'late'];let resolve:(value:string)=>void=()=>{},signal:AbortSignal|undefined
 const late=client.fetchQuery({queryKey:lateKey,queryFn:({signal:s})=>{signal=s;return new Promise<string>(r=>{resolve=r})}}).catch(()=>null)
 await clearClientCardCache(client,other);resolve('old');await late
 assert.equal(signal?.aborted,true);assert.equal(client.getQueryData(keys[0]),undefined);assert.equal(client.getQueryData(lateKey),undefined)
 for(const key of keys.slice(1))assert.equal(client.getQueryData(key),'metadata')
 await clearClientCardCache(client);assert.equal(client.getQueryData(keys[1]),undefined)
 assert.equal(client.getQueryData(ADMIN_SESSION_KEY),'metadata');client.clear()
})

test('connected cards expose only chosen pseudonym and consumed timestamp, no credentials',async()=>{
 const consumed={...card,pseudonym:'Synthetic alias',invitation:{...card.invitation,status:'CONSUMED',consumedAt:card.createdAt}}
 globalThis.fetch=async()=>response({card:consumed})
 assert.equal((await getClientCard(actor,cardId)).pseudonym,'Synthetic alias')
 globalThis.fetch=async()=>response({card:{...consumed,pseudonym:null}})
 await assert.rejects(getClientCard(actor,cardId),ProtocolError)
 globalThis.fetch=async()=>response({card:{...card,pseudonym:'Synthetic alias'}})
 await assert.rejects(getClientCard(actor,cardId),ProtocolError)
})