import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {afterEach,test} from 'node:test'
import {ApiError,ProtocolError} from '../src/shared/api/http.ts'
import {acceptExistingClient,acceptNewClient,getClientSession,loginClient,logoutClient,prepareClient,recoverClient,rotateRecovery,acceptNewInput,clientLoginInput,recoverySchema,passwordSchema} from '../src/entities/client-session/index.ts'

const actor=randomUUID(),other=randomUUID(),cardId=randomUUID(),id=randomUUID()
const login='CL-'+'A'.repeat(16),recoveryCode='A'.repeat(22),token='A'.repeat(43),code='0123456789AB',password='  fifteen-character password  '
const timestamp='2026-12-30T12:00:00.000Z'
const session={client:{id:actor,role:'CLIENT',login,credentialVersion:1},memberships:[{id,cardId,pseudonym:'Synthetic alias',joinedAt:timestamp}]}
const prepared={setupToken:token,login,recoveryCode,expiresAt:timestamp}
const originalFetch=globalThis.fetch
afterEach(()=>{globalThis.fetch=originalFetch})
const response=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status})
test('strict credential shapes preserve password spacing and case-sensitive recovery, reject extras',()=>{
 assert.equal(recoverySchema.safeParse('A'.repeat(21)+'B').success,false)
 assert.equal(recoverySchema.safeParse('a'.repeat(21)+'Q').success,true)
 assert.equal(passwordSchema.parse(password),password)
 assert.equal(clientLoginInput.safeParse({login,password,email:'fixture@example.test'}).success,false)
 assert.equal(acceptNewInput.safeParse({code,setupToken:token,pseudonym:'x\u0000y',password}).success,false)
 assert.equal(acceptNewInput.safeParse({code,setupToken:token,pseudonym:'',password}).success,false)
 assert.equal(acceptNewInput.parse({code,setupToken:token,pseudonym:'  Synthetic  ',password}).pseudonym,'Synthetic')
})
test('all client endpoints use same origin, expected actor only for authenticated writes, token header only and exact bodies',async()=>{
 const signal=new AbortController().signal
 const calls:Array<{path:string;init:RequestInit|undefined;headers:Headers}>=[]
 globalThis.fetch=async(url,init)=>{
  const path=String(url),headers=new Headers(init?.headers)
  assert.equal(init?.cache,'no-store');assert.equal(init?.redirect,'error');assert.equal(init?.referrerPolicy,'no-referrer');assert.equal(init?.signal,signal)
  assert.equal(headers.get('X-Expected-Psychologist-Id'),null);assert.equal(headers.get('X-Expected-Admin-Id'),null)
  calls.push({path,init,headers})
  if(path.endsWith('/prepare'))return response(prepared,201)
  if(path.endsWith('/recover')||path.endsWith('/rotate'))return response({recoveryCode})
  if(path.endsWith('/logout'))return new Response(null,{status:204})
  return response(session,path.includes('accept-')?201:200)
 }
 await prepareClient(token,code,signal)
 await acceptNewClient(token,{code,setupToken:token,pseudonym:' Synthetic alias ',password},signal)
 await loginClient({login,password},signal);await getClientSession(signal)
 await acceptExistingClient(token,actor,{code,pseudonym:'Synthetic alias'},signal)
 await logoutClient(actor,signal)
 await recoverClient({login,recoveryCode,newPassword:password},signal)
 await rotateRecovery(actor,{password,expectedCredentialVersion:1},signal)
 assert.deepEqual(calls.map(c=>c.path),['/api/v1/client/invitations/prepare','/api/v1/client/invitations/accept-new','/api/v1/client/auth/login','/api/v1/client/auth/me','/api/v1/client/invitations/accept-existing','/api/v1/client/auth/logout','/api/v1/client/auth/recover','/api/v1/client/auth/recovery/rotate'])
 for(const [i,c] of calls.entries()){
  assert.equal(c.headers.get('X-Expected-Client-Id'),[4,5,7].includes(i)?actor:null)
  assert.equal(c.headers.get('X-Invitation-Token'),[0,1,4].includes(i)?token:null)
  assert.equal(c.init?.credentials,i===0?'omit':'include')
 }
 assert.deepEqual(JSON.parse(String(calls[1].init?.body)),{code,setupToken:token,pseudonym:'Synthetic alias',password})
 assert.deepEqual(JSON.parse(String(calls[4].init?.body)),{code,pseudonym:'Synthetic alias'})
 assert.deepEqual(JSON.parse(String(calls[7].init?.body)),{password,expectedCredentialVersion:1})
})
test('client sessions reject foreign role, leaked clinical metadata and wrong expected actor',async()=>{
 globalThis.fetch=async()=>response({...session,client:{...session.client,role:'PSYCHOLOGIST'}})
 await assert.rejects(getClientSession(),ProtocolError)
 globalThis.fetch=async()=>response({...session,memberships:[{...session.memberships[0],score:0}]})
 await assert.rejects(getClientSession(),ProtocolError)
 globalThis.fetch=async()=>response({...session,client:{...session.client,id:other}})
 await assert.rejects(acceptExistingClient(token,actor,{code,pseudonym:'Synthetic'}),ProtocolError)
 globalThis.fetch=async()=>response({...prepared,recoveryCode:'not-valid'})
 await assert.rejects(prepareClient(token,code),ProtocolError)
})
test('auth error distinctions and ambiguous writes never auto-retry or retain unknown response details',async()=>{
 let count=0
 globalThis.fetch=async()=>{count++;return response({error:{code:'SESSION_CHANGED',fields:{password:'secret'}}},409)}
 await assert.rejects(rotateRecovery(actor,{password,expectedCredentialVersion:1}),e=>e instanceof ApiError&&e.code==='SESSION_CHANGED'&&Object.keys(e.fields).length===0)
 assert.equal(count,1)
 globalThis.fetch=async()=>response({error:{code:'INVALID_CREDENTIALS'}},401)
 assert.equal(await getClientSession(),null)
 await assert.rejects(loginClient({login,password}),e=>e instanceof ApiError&&e.status===401)
 globalThis.fetch=async()=>response({error:{code:'INVITATION_UNAVAILABLE'}},404)
 await assert.rejects(prepareClient(token,code),e=>e instanceof ApiError&&e.status===404)
 globalThis.fetch=async()=>response({},500)
 await assert.rejects(getClientSession(),e=>e instanceof ApiError&&e.status===500)
})
