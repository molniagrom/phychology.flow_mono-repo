import assert from 'node:assert/strict'
import {test,afterEach} from 'node:test'
import {randomUUID} from 'node:crypto'
import {psychologistHomeSchema,readPsychologistHome} from '../src/entities/psychologist-home/index.ts'
import {loadVerifiedHome} from '../src/features/psychologist-home/model/homeAccess.ts'
import {registerDemoReset,resetMockTherapy} from '../src/widgets/demo-dashboard/model/demoLifecycle.ts'
import {ApiError,ProtocolError} from '../src/shared/api/http.ts'
const id=()=>randomUUID(),actorId=id(),cardId=id()
const client={cardId,number:1,pseudonym:'Synthetic',protocolTitle:'P',stageTitle:'S'}
const completed={assignmentId:id(),cardId,pseudonym:client.pseudonym,title:'Completed synthetic',kind:'BUILT_IN',mode:'single',availability:'COMPLETED',completed:1,total:1,nextPlannedDate:null,linkOnly:false}
const link={assignmentId:id(),cardId,pseudonym:client.pseudonym,title:'Link only',kind:'EXTERNAL',mode:'single',availability:'AVAILABLE',completed:null,total:1,nextPlannedDate:'2026-12-20',linkOnly:true}
const recurring={assignmentId:id(),cardId,pseudonym:client.pseudonym,title:'Series',kind:'BUILT_IN',mode:'calendar',availability:'PAUSED',completed:1,total:3,nextPlannedDate:'2027-01-01',linkOnly:false}
const data={metrics:{linkedClients:1,assignments:3,completedPassages:2,activeInvitations:0},clients:[client],recentAssignments:[completed,link,recurring]}
const empty={metrics:{linkedClients:0,assignments:0,completedPassages:0,activeInvitations:0},clients:[],recentAssignments:[]}
const previousFetch=globalThis.fetch
afterEach(()=>{globalThis.fetch=previousFetch})
test('verified real home distinguishes true zero, completed passage and untracked external link',()=>{
 assert.equal(psychologistHomeSchema.safeParse(empty).success,true)
 assert.equal(psychologistHomeSchema.safeParse(data).success,true)
 for(const invalid of [{...data,metrics:{...data.metrics,sessions:5}},{...data,clients:[{...client,email:'someone@example.invalid'}]},{...data,recentAssignments:[{...link,completed:0}]},{...data,recentAssignments:[{...completed,completed:0}]},{...data,recentAssignments:[{...recurring,nextPlannedDate:null}]},{...data,recentAssignments:[{...link,url:'https://example.invalid'}]},{...data,clients:[client,client]}])assert.equal(psychologistHomeSchema.safeParse(invalid).success,false)
})
test('real home uses expected authenticated actor and no cache/redirect/referrer',async()=>{
 globalThis.fetch=async(url,init)=>{
  assert.match(String(url),/\/psychologist\/dashboard$/)
  assert.equal(new Headers(init?.headers).get('X-Expected-Psychologist-Id'),actorId)
  assert.equal(init?.credentials,'include');assert.equal(init?.cache,'no-store');assert.equal(init?.redirect,'error');assert.equal(init?.referrerPolicy,'no-referrer')
  return new Response(JSON.stringify(data))
 }
 assert.deepEqual(await readPsychologistHome(actorId),data)
 globalThis.fetch=async()=>new Response(JSON.stringify({...empty,metrics:{...empty.metrics,linkedClients:-1}}))
 await assert.rejects(readPsychologistHome(actorId),ProtocolError)
})
test('home read verifies actor before and after, delayed different actor never returns prior private data',async()=>{
 let checks=0,reads=0,switched=false
 globalThis.fetch=async(url)=>{
  if(String(url).endsWith('/auth/me')){
   checks++;return new Response(JSON.stringify({user:{id:switched?id():actorId,displayName:'Synthetic owner',email:'owner@example.invalid',role:'PSYCHOLOGIST'}}))
  }
  reads++;switched=true;return new Response(JSON.stringify(data))
 }
 await assert.rejects(loadVerifiedHome(actorId,new AbortController().signal),(error:unknown)=>error instanceof ApiError&&error.code==='SESSION_CHANGED')
 assert.equal(checks,2);assert.equal(reads,1)
})
test('aborted home request returns no old actor payload even if fetch transport ignores abort',async()=>{
 const controller=new AbortController()
 globalThis.fetch=async(url)=>{
  if(String(url).endsWith('/auth/me'))return new Response(JSON.stringify({user:{id:actorId,displayName:'Synthetic owner',email:'owner@example.invalid',role:'PSYCHOLOGIST'}}))
  controller.abort();return new Response(JSON.stringify(data))
 }
 await assert.rejects(loadVerifiedHome(actorId,controller.signal))
})
test('logout reset is harmless before any lazy demo is loaded and invokes registered demo reset afterward',()=>{
 resetMockTherapy()
 let resets=0;registerDemoReset(()=>{resets++});resetMockTherapy();assert.equal(resets,1)
})