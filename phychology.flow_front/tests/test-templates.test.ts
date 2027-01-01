import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { afterEach,test } from 'node:test'
import { QueryClient } from '@tanstack/react-query'
import { ApiError,ProtocolError } from '../src/shared/api/http.ts'
import { createDraft,startDraft,getTemplateDraft,saveDraft,deleteDraft,publishDraft,copyTemplate,changeCopyPolicy,
 getPublishedTemplates,getDraftTemplates,getTemplateVersion,getExternalLinks,createExternalLink,
 draftContentSchema,canSaveDraft,publishable,externalInputSchema,templateKey,type TemplateActor,type DraftTemplate,type PublishedTemplate,type DraftContent } from '../src/entities/test-template/index.ts'
import { clearTemplateCache } from '../src/entities/test-template/templateCache.ts'
import { SESSION_KEY } from '../src/entities/session/model/session.ts'
import { ADMIN_SESSION_KEY } from '../src/entities/admin-session/index.ts'

const psych:TemplateActor={role:'PSYCHOLOGIST',id:randomUUID()}
const admin:TemplateActor={role:'ADMIN',id:randomUUID()}
const id=randomUUID(),version=randomUUID(),base=randomUUID()
const content:DraftContent={title:'Synthetic form',author:'Author',instructions:'Use fictional answers',questions:[
 {id:randomUUID(),type:'TEXT',prompt:'Note',required:false},
 {id:randomUUID(),type:'SINGLE_CHOICE',prompt:'Pick',required:true,options:['One','Two']},
 {id:randomUUID(),type:'NUMBER',prompt:'Number',required:false,min:0,max:7},
]}
const draft:DraftTemplate={templateId:id,scope:'PERSONAL',revision:1,baseVersionId:null,sourceVersionId:null,copyAllowed:false,kind:'UNSCORED',...content,updatedAt:'2026-12-30T10:00:00.000Z'}
const published:PublishedTemplate={templateId:id,scope:'PERSONAL',versionId:version,versionNumber:1,sourceVersionId:null,copyAllowed:false,kind:'UNSCORED',...content,publishedAt:'2026-12-30T10:01:00.000Z'}
const {questions: q1,instructions:i1,...draftSummaryBase}=draft
const {questions:q2,instructions:i2,...publishedSummaryBase}=published
const draftSummary={...draftSummaryBase,questionCount:q1.length}
const publishedSummary={...publishedSummaryBase,questionCount:q2.length}
void i1;void i2
const originalFetch=globalThis.fetch
afterEach(()=>{globalThis.fetch=originalFetch})
const response=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status})

test('draft accepts incomplete fields; strict question union and publish checks no synthetic scoring',()=>{
 assert.equal(draftContentSchema.safeParse({title:'',author:'',instructions:'',questions:[]}).success,true)
 assert.equal(publishable({title:'',author:'',instructions:'',questions:[]}),false)
 assert.equal(publishable(content),true)
 assert.equal(publishable({...content,questions:[{...content.questions[1] as Extract<DraftContent['questions'][number],{type:'SINGLE_CHOICE'}>,options:['A',' A ']}]}),false)
 assert.equal(publishable({...content,questions:[{id:randomUUID(),type:'NUMBER',prompt:'X',required:false,min:5,max:1}]}),false)
 assert.equal(draftContentSchema.safeParse({...content,questions:[{...content.questions[0],score:0}]}).success,false)
 assert.equal(draftContentSchema.safeParse({...content,questions:[content.questions[0],content.questions[0]]}).success,false)
 assert.equal(draftContentSchema.safeParse({...content,questions:Array.from({length:61},()=>({id:randomUUID(),type:'TEXT',prompt:'',required:false}))}).success,false)
 assert.equal(draftContentSchema.safeParse({...content,questions:Array.from({length:60},()=>({id:randomUUID(),type:'SINGLE_CHOICE',prompt:'я'.repeat(500),required:true,options:Array.from({length:20},()=> 'я'.repeat(200))}))}).success,false)
})
test('template endpoints send role header, strict wire fields and generation CAS, never actor in body',async()=>{
 const signal=new AbortController().signal
 const calls:Array<{url:string;init:RequestInit|undefined}>=[]
 globalThis.fetch=async(url,init)=>{
  const path=String(url),adminReq=path.includes('/admin/')
  assert.equal(new Headers(init?.headers).get(adminReq?'X-Expected-Admin-Id':'X-Expected-Psychologist-Id'),adminReq?admin.id:psych.id)
  assert.equal(init?.credentials,'include');assert.equal(init?.cache,'no-store')
  calls.push({url:path,init})
  if(path.includes('external-test-links')){
   const link={id:randomUUID(),title:'Reference',url:'https://example.org/test#one',sourceNote:'',createdAt:'2026-12-30T10:02:00.000Z'}
   return response(init?.method==='POST'?{link}:{items:[link],page:1,limit:20,total:1})
  }
  if(path.endsWith('/copy-policy'))return response({templateId:id,copyAllowed:true})
  if(path.endsWith('/copy'))return response({draft:{...draft,sourceVersionId:version}})
  if(path.endsWith('/publish'))return response({template:published})
  if(path.endsWith('/draft')&&init?.method==='PATCH')return response({draft:{...draft,baseVersionId:base,revision:2}})
  if(path.endsWith('/draft')&&init?.method==='POST')return response({draft:{...draft,baseVersionId:version}})
  if(path.endsWith('/draft'))return response({draft})
  if(path.endsWith('/drafts')&&init?.method==='POST')return response({draft:adminReq?{...draft,scope:'GLOBAL',copyAllowed:true}:draft})
  if(path.includes('/drafts?page='))return response({items:[draftSummary],page:1,limit:20,total:1})
  if(path.includes('/versions/'))return response({template:published})
  return response({items:[publishedSummary],page:1,limit:20,total:1})
 }
 await getPublishedTemplates(psych,1,signal);await getDraftTemplates(psych,1,signal)
 await getTemplateVersion(psych,version,signal);await getTemplateDraft(psych,id,signal)
 await createDraft(admin,true);await createDraft(psych)
 await startDraft(psych,id,version);await saveDraft(psych,id,1,base,content);await publishDraft(psych,id,2,base)
 await copyTemplate(psych,version);await changeCopyPolicy(admin,id,true)
 await getExternalLinks(psych,1,signal);await createExternalLink(psych,{title:'Reference',url:'https://example.org/test#one',sourceNote:''})
 assert.deepEqual(calls.slice(0,4).map(c=>c.init?.signal),[signal,signal,signal,signal])
 const body=(i:number)=>JSON.parse(String(calls[i].init?.body))
 assert.deepEqual(body(4),{copyAllowed:true});assert.deepEqual(body(5),{})
 assert.deepEqual(body(6),{expectedVersionId:version})
 assert.deepEqual(body(7),{expectedRevision:1,expectedBaseVersionId:base,...content})
 assert.deepEqual(body(8),{expectedRevision:2,expectedBaseVersionId:base})
 assert.deepEqual(body(9),{});assert.deepEqual(body(10),{copyAllowed:true})
 assert.deepEqual(body(12),{title:'Reference',url:'https://example.org/test#one',sourceNote:''})
})
test('stale generation conflict remains distinct from session change and is not auto-retried',async()=>{
 for(const code of ['DRAFT_CONFLICT','VERSION_CONFLICT','SESSION_CHANGED']){
  let calls=0
  globalThis.fetch=async(_url,init)=>{calls++;const body=JSON.parse(String(init?.body));assert.equal(body.expectedBaseVersionId,null);return response({error:{code}},409)}
  await assert.rejects(saveDraft(psych,id,1,null,content),e=>e instanceof ApiError&&e.status===409&&e.code===code)
  assert.equal(calls,1)
 }
 globalThis.fetch=async()=>response({draft:{...draft,baseVersionId:base,revision:2}})
 await assert.rejects(saveDraft(psych,id,1,null,content),ProtocolError)
})
test('role and DTO mismatch fail closed; unsafe external URLs are rejected',async()=>{
 globalThis.fetch=async()=>response({items:[publishedSummary],page:1,limit:20,total:1})
 await assert.rejects(getPublishedTemplates(admin,1),ProtocolError)
 globalThis.fetch=async()=>response({draft:{...draft,scope:'GLOBAL'}})
 await assert.rejects(getTemplateDraft(psych,id),ProtocolError)
 for(const url of ['http://example.org','https://localhost/test','https://127.0.0.1/test','https://user:pass@example.org','https://example.org/test?q=x','https://example.org/test?','javascript:alert(1)','https://box.lan/test','https://box.onion/test','https://box.arpa/test','https://%65xample.org/test','https://example.org:8443/test','https://éxample.org/test','https://example.org\\test','https://example.org/test path']){
  assert.equal(externalInputSchema.safeParse({title:'X',url,sourceNote:''}).success,false,url)
 }
 assert.equal(externalInputSchema.safeParse({title:'Reference',url:'https://example.org/test#one',sourceNote:''}).success,true)
})
test('role-scoped template cache retires old actor without admin/psychologist/protocol cache collisions',async()=>{
 const client=new QueryClient(),other={...psych,id:randomUUID()}
 const oldKey=[...templateKey(psych),'list'],newKey=[...templateKey(other),'list'],adminKey=[...templateKey(admin),'list'],protocolKey=['psychologist','protocols',psych.id]
 for(const key of [oldKey,newKey,adminKey,protocolKey,SESSION_KEY,ADMIN_SESSION_KEY])client.setQueryData(key,'keep')
 const lateKey=[...templateKey(psych),'detail',id]
 let resolver:(value:string)=>void=()=>{}
 let signal:AbortSignal|undefined
 const late=client.fetchQuery({queryKey:lateKey,queryFn:({signal:s})=>{signal=s;return new Promise<string>(resolve=>{resolver=resolve})}}).catch(()=>null)
 await clearTemplateCache(client,'PSYCHOLOGIST',other.id)
 resolver('old');await late
 assert.equal(signal?.aborted,true)
 assert.equal(client.getQueryData(oldKey),undefined);assert.equal(client.getQueryData(lateKey),undefined)
 for(const key of [newKey,adminKey,protocolKey,SESSION_KEY,ADMIN_SESSION_KEY])assert.equal(client.getQueryData(key),'keep')
 await clearTemplateCache(client,'ADMIN')
 assert.equal(client.getQueryData(adminKey),undefined);assert.equal(client.getQueryData(newKey),'keep')
 client.clear()
})

test('content-only published decode is independent from exact PATCH CAS envelope byte limit',async()=>{
 const c:DraftContent={title:'Boundary',author:'',instructions:'',questions:Array.from({length:60},()=>({
  type:'SINGLE_CHOICE',id:randomUUID(),prompt:'x'.repeat(500),required:true,
  options:Array.from({length:20},(_,i)=>String(i).padStart(2,'0')+'x'.repeat(198)),
 }))}
 const size=()=>Buffer.byteLength(JSON.stringify({expectedRevision:1,expectedBaseVersionId:null,...c}),'utf8')
 for(const q of c.questions){
  if(q.type!=='SINGLE_CHOICE')continue
  for(let i=0;i<q.options.length&&size()>256*1024-1;i++){
   const excess=size()-(256*1024-1)
   q.options[i]=q.options[i].slice(0,Math.max(2,q.options[i].length-excess))
  }
 }
 assert.equal(size(),256*1024-1)
 assert.equal(draftContentSchema.safeParse(c).success,true)
 assert.equal(canSaveDraft(1,null,c),true)
 assert.equal(canSaveDraft(1,base,c),false)
 assert.equal(publishable(c),true)
 globalThis.fetch=async()=>response({template:{...published,...c}})
 assert.equal((await getTemplateVersion(psych,version)).questions.length,60)
})

test('reopened draft accepts a new monotonic revision but never the wrong base',async()=>{
 globalThis.fetch=async(_url,init)=>{
  assert.deepEqual(JSON.parse(String(init?.body)),{expectedVersionId:version})
  return response({draft:{...draft,baseVersionId:version,revision:27}})
 }
 const reopened=await startDraft(psych,id,version)
 assert.equal(reopened.revision,27)
 globalThis.fetch=async()=>response({draft:{...draft,baseVersionId:base,revision:28}})
 await assert.rejects(startDraft(psych,id,version),ProtocolError)
 globalThis.fetch=async()=>response({draft:{...draft,baseVersionId:version,revision:0}})
 await assert.rejects(startDraft(psych,id,version),ProtocolError)
 globalThis.fetch=async()=>response({draft:{...draft,baseVersionId:version,revision:2_147_483_648}})
 await assert.rejects(startDraft(psych,id,version),ProtocolError)
})

test('delete draft sends exact role, id, revision and nullable published base; requires exact receipt',async()=>{
 for(const [actor,expectedBase] of [[psych,null],[admin,base]] as const){
  let calls=0
  const controller=new AbortController()
  globalThis.fetch=async(url,init)=>{
   calls++
   assert.equal(String(url),'/api/v1/'+actor.role.toLowerCase()+'/test-templates/'+id+'/draft')
   assert.equal(init?.method,'DELETE')
   assert.equal(init?.signal,controller.signal)
   assert.equal(init?.redirect,'error')
   assert.equal(init?.referrerPolicy,'no-referrer')
   assert.equal(init?.credentials,'include')
   assert.equal(init?.cache,'no-store')
   assert.equal(new Headers(init?.headers).get(actor.role==='ADMIN'?'X-Expected-Admin-Id':'X-Expected-Psychologist-Id'),actor.id)
   assert.deepEqual(JSON.parse(String(init?.body)),{expectedRevision:27,expectedBaseVersionId:expectedBase})
   return response({templateId:id,deletedRevision:27,baseVersionId:expectedBase,deleted:true})
  }
  assert.deepEqual(await deleteDraft(actor,id,27,expectedBase,controller.signal),{templateId:id,deletedRevision:27,baseVersionId:expectedBase,deleted:true})
  assert.equal(calls,1)
 }
})

test('wrong or extra deletion receipt, unknown outcome, stale conflict and invalid CAS never yield success or auto retry',async()=>{
 const good={templateId:id,deletedRevision:27,baseVersionId:base,deleted:true}
 for(const wrong of [{...good,templateId:randomUUID()},{...good,deletedRevision:28},{...good,baseVersionId:null},{...good,deleted:false},{...good,extra:'unexpected'}]){
  let calls=0
  globalThis.fetch=async()=>{calls++;return response(wrong)}
  await assert.rejects(deleteDraft(psych,id,27,base),ProtocolError)
  assert.equal(calls,1)
 }
 for(const [status,code] of [[409,'DRAFT_CONFLICT'],[404,'NOT_FOUND'],[423,'SESSION_LOCKED'],[429,'RATE_LIMITED'],[503,'UNAVAILABLE']] as const){
  let calls=0
  globalThis.fetch=async()=>{calls++;return response({error:{code}},status)}
  await assert.rejects(deleteDraft(psych,id,27,base),e=>e instanceof ApiError&&e.status===status&&e.code===code)
  assert.equal(calls,1)
 }
 let calls=0
 globalThis.fetch=async()=>{calls++;return response(good)}
 await assert.rejects(deleteDraft(psych,id,0,base))
 await assert.rejects(deleteDraft(psych,id,2_147_483_648,base))
 await assert.rejects(deleteDraft(psych,id,27,'not-uuid'))
 assert.equal(calls,0)
})
