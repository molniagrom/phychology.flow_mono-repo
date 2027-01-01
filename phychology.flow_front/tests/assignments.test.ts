import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {afterEach,test} from 'node:test'
import {QueryClient} from '@tanstack/react-query'
import {ApiError,ProtocolError} from '../src/shared/api/http.ts'
import {assignmentInputSchema,assignmentsKey,createAssignment,getPsychAssignments,getClientAssignments,getClientAssignment,type AssignmentInput} from '../src/entities/assignment/index.ts'
import {clearClientCardCache} from '../src/entities/client-card/clientCardCache.ts'

const actor=randomUUID(),client=randomUUID(),card=randomUUID(),member=randomUUID(),version=randomUUID(),id=randomUUID(),protocolVersionId=randomUUID(),stageId=randomUUID()
const createdAt='2026-12-30T10:00:00.000Z'
const input:AssignmentInput={clientRequestId:randomUUID(),source:{kind:'BUILT_IN',versionId:version,resultVisibility:'FULL'},schedule:{mode:'single',total:1,firstDate:'2027-01-15',timeZone:'Europe/Chisinau',earlyOpeningDays:2}}
const schedule={...input.schedule,opensOn:'2027-01-13',availability:'AVAILABLE_EARLY'}
const source={kind:'BUILT_IN',versionId:version,title:'Synthetic template',versionNumber:1,resultVisibility:'FULL'}
const psych={id,cardId:card,protocolVersionId,stageId,createdAt,schedule,source}
const clientSchedule={mode:'single',availability:'AVAILABLE_EARLY',nextOccurrenceId:null,nextPlannedDate:'2027-01-15',nextOpensOn:'2027-01-13',submittedAt:null}
const summary={id,createdAt,schedule:clientSchedule,source:{kind:'BUILT_IN',versionId:version,title:'Synthetic template',versionNumber:1}}
const content={kind:'BUILT_IN',title:source.title,instructions:'Synthetic instructions',questions:[{id:randomUUID(),type:'TEXT',prompt:'Synthetic prompt',required:true}]}
const externalSummary={...summary,source:{kind:'EXTERNAL',title:'Synthetic external'}}
const url='https://public.example.com/test'
const original=globalThis.fetch
afterEach(()=>{globalThis.fetch=original})
const response=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status})
const page=(item:unknown)=>({items:[item],page:1,limit:20,total:1})
test('single exact schema accepts civil date, rejects series, unsafe external URL and controls',()=>{
 assert.equal(assignmentInputSchema.safeParse(input).success,true)
 for(const schedule of [{...input.schedule,total:2},{...input.schedule,firstDate:'2027-02-30'},{...input.schedule,earlyOpeningDays:31},{...input.schedule,timeZone:'not-a-zone'}]){
  assert.equal(assignmentInputSchema.safeParse({...input,schedule}).success,false)
 }
 for(const url of ['https://localhost/path','https://public.example.com/?id=secret','http://public.example.com','https://a.lan/path','https://someone@public.example.com/path']){
  assert.equal(assignmentInputSchema.safeParse({...input,source:{kind:'EXTERNAL',title:'Synthetic',url,sourceNote:''}}).success,false)
 }
 assert.equal(assignmentInputSchema.safeParse({...input,source:{kind:'EXTERNAL',title:'Synthetic',url,sourceNote:'a\u0000b'}}).success,false)
 const normalized=assignmentInputSchema.parse({...input,source:{kind:'EXTERNAL',title:' Synthetic ',url:'https://PUBLIC.example.com',sourceNote:' note '}})
 assert.deepEqual(normalized.source,{kind:'EXTERNAL',title:'Synthetic',url:'https://public.example.com/',sourceNote:' note '})
})
test('real backend shape without plannedWindows and exact role/card/member/idempotency guards',async()=>{
 const signal=new AbortController().signal,calls:Array<{path:string;init:RequestInit|undefined}>=[]
 globalThis.fetch=async(url,init)=>{
  const path=String(url),headers=new Headers(init?.headers);calls.push({path,init})
  assert.equal(init?.cache,'no-store');assert.equal(init?.credentials,'include');assert.equal(init?.signal,signal)
  assert.equal(init?.referrerPolicy,'no-referrer');assert.equal(init?.redirect,'error')
  if(path.includes('/psychologist/')){assert.equal(headers.get('X-Expected-Psychologist-Id'),actor);assert.equal(headers.has('X-Expected-Client-Id'),false);return init?.method==='POST'?response({assignment:psych},201):response(page(psych))}
  assert.equal(headers.get('X-Expected-Client-Id'),client);assert.equal(headers.has('X-Expected-Psychologist-Id'),false)
  return path.endsWith(id)?response({assignment:{...summary,content}}):response(page(summary))
 }
 await getPsychAssignments(actor,card,1,signal);await createAssignment(actor,card,input,signal);await getClientAssignments(client,member,1,signal);await getClientAssignment(client,member,id,signal)
 assert.deepEqual(calls.map(x=>x.path),['/api/v1/psychologist/client-cards/'+card+'/assignments?page=1&limit=20','/api/v1/psychologist/client-cards/'+card+'/assignments','/api/v1/client/memberships/'+member+'/assignments?page=1&limit=20','/api/v1/client/memberships/'+member+'/assignments/'+id])
 assert.deepEqual(JSON.parse(String(calls[1].init?.body)),input)
})
test('strict client list and detail reject leaked link, source note, clinical keys, wrong id and unopened content',async()=>{
 for(const item of [{...externalSummary,source:{...externalSummary.source,url}},{...summary,source:{...summary.source,resultVisibility:'FULL'}},{...summary,sourceNote:'private'},{...summary,cardId:card},{...summary,schedule:{...schedule,plannedWindows:[]}}]){
  globalThis.fetch=async()=>response(page(item));await assert.rejects(getClientAssignments(client,member,1),ProtocolError)
 }
 for(const assignment of [{...summary,id:randomUUID(),content},{...summary,schedule:{...schedule,availability:'NOT_YET_OPEN'},content},{...summary,content:{...content,score:0}},{...summary,content:{...content,questions:[{...content.questions[0],correctAnswer:'hidden'}]}},{...externalSummary,content:{kind:'EXTERNAL',title:externalSummary.source.title,url,sourceNote:'private'}}]){
  globalThis.fetch=async()=>response({assignment});await assert.rejects(getClientAssignment(client,member,id),ProtocolError)
 }
 globalThis.fetch=async()=>response({assignment:{...externalSummary,content:{kind:'EXTERNAL',title:externalSummary.source.title,url}}})
 assert.equal((await getClientAssignment(client,member,id)).content.kind,'EXTERNAL')
 globalThis.fetch=async()=>response({error:{code:'ASSIGNMENT_NOT_OPEN'}},409)
 await assert.rejects(getClientAssignment(client,member,id),e=>e instanceof ApiError&&e.status===409&&e.code==='ASSIGNMENT_NOT_OPEN')
})
test('explicit same request replay uses same payload and no automatic retry on network, conflict or rate limit',async()=>{
 const bodies:unknown[]=[]
 let status=503
 globalThis.fetch=async(_url,init)=>{bodies.push(JSON.parse(String(init?.body)));return status===200?response({assignment:psych},200):response({error:{code:status===409?'ASSIGNMENT_CONFLICT':'RATE_LIMITED'}},status)}
 await assert.rejects(createAssignment(actor,card,input),ApiError);assert.equal(bodies.length,1)
 status=429;await assert.rejects(createAssignment(actor,card,input),ApiError);assert.equal(bodies.length,2)
 status=200;assert.equal((await createAssignment(actor,card,input)).id,id);assert.equal(bodies.length,3)
 assert.deepEqual(bodies,[input,input,input])
})
test('assignment metadata cache scope retires old actor, keeps current actor and other roles',async()=>{
 const cache=new QueryClient(),other=randomUUID()
 cache.setQueryData([...assignmentsKey(actor,card),1],'old');cache.setQueryData([...assignmentsKey(other,card),1],'current');cache.setQueryData(['admin','test-templates',actor],'admin')
 await clearClientCardCache(cache,other)
 assert.equal(cache.getQueryData([...assignmentsKey(actor,card),1]),undefined);assert.equal(cache.getQueryData([...assignmentsKey(other,card),1]),'current');assert.equal(cache.getQueryData(['admin','test-templates',actor]),'admin');cache.clear()
})
