import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {afterEach,test} from 'node:test'
import {ApiError,ProtocolError} from '../src/shared/api/http.ts'
import {assignmentInputSchema,createAssignment,getPsychAssignments,getClientAssignments,type AssignmentInput} from '../src/entities/assignment/index.ts'
import {getClientOccurrences,getClientOccurrence,getPsychOccurrences} from '../src/entities/occurrence/index.ts'
import {getClientAttempt,startClientAttempt,saveClientAttempt,submitClientAttempt,getPsychSubmittedAttempt} from '../src/entities/client-attempt/index.ts'
const actor=randomUUID(),client=randomUUID(),member=randomUUID(),card=randomUUID(),assignment=randomUUID(),version=randomUUID(),pvid=randomUUID(),stage=randomUUID(),occurrenceId=randomUUID(),next=randomUUID(),attemptId=randomUUID(),questionId=randomUUID()
const createdAt='2026-12-30T10:00:00.000Z'
const input:AssignmentInput={clientRequestId:randomUUID(),source:{kind:'BUILT_IN',versionId:version,resultVisibility:'FULL'},schedule:{mode:'calendar',total:2,firstDate:'2027-01-15',timeZone:'UTC',earlyOpeningDays:2,intervalDays:7,missedPolicy:'continue'}}
const schedule={...input.schedule,opensOn:'2027-01-13',availability:'AVAILABLE_EARLY',completed:0,cancelled:0,nextOccurrenceId:occurrenceId,nextPlannedDate:'2027-01-15',nextOpensOn:'2027-01-13'}
const summary={id:assignment,createdAt,schedule,source:{kind:'BUILT_IN',title:'Synthetic',versionId:version,versionNumber:1}}
const psych={...summary,cardId:card,protocolVersionId:pvid,stageId:stage,source:{...summary.source,resultVisibility:'FULL'}}
const clientSchedule={mode:'calendar',availability:'AVAILABLE_EARLY',nextOccurrenceId:occurrenceId,nextPlannedDate:'2027-01-15',nextOpensOn:'2027-01-13',submittedAt:null}
const clientSummary={...summary,schedule:clientSchedule}
const first={id:occurrenceId,slotNo:1,plannedDate:'2027-01-15',opensOn:'2027-01-13',nominalPlannedDate:'2027-01-15',nominalOpensOn:'2027-01-13',status:'AVAILABLE_EARLY',submittedAt:null,completedOn:null}
const second={id:next,slotNo:2,plannedDate:'2027-01-22',opensOn:'2027-01-20',nominalPlannedDate:'2027-01-22',nominalOpensOn:'2027-01-20',status:'NOT_YET_OPEN',submittedAt:null,completedOn:null}
const list={items:[first,second],completed:0,cancelled:0,total:2,nextOccurrenceId:occurrenceId}
const project=(i:typeof first)=>({id:i.id,plannedDate:i.plannedDate,opensOn:i.opensOn,status:i.status,submittedAt:null,completedOn:null})
const current=project(first),clientList={items:[current],nextOccurrenceId:occurrenceId}
const withoutSlot=<T extends {slotNo:number}>(v:T)=>{const {slotNo,...rest}=v;void slotNo;return rest}
const psychList={...list,items:list.items.map(i=>({...i,decisionRevision:0,decisions:[],canCancel:false,transferWindow:null}))}
const content={kind:'BUILT_IN',title:'Synthetic',instructions:'',questions:[{id:questionId,type:'NUMBER',prompt:'Synthetic quantity',required:true,min:0,max:10}]}
const draft={id:attemptId,assignmentId:assignment,occurrenceId,slotNo:1,status:'DRAFT',revision:1,position:0,startedAt:createdAt,updatedAt:createdAt,submittedAt:null,answers:[]}
const answers=[{questionId,type:'NUMBER' as const,value:0}]
const saved={...draft,revision:2,answers}
const submitted={...saved,status:'SUBMITTED',revision:3,submittedAt:createdAt,answers:[]}
const original=globalThis.fetch
afterEach(()=>{globalThis.fetch=original})
const response=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status})
const page=(item:unknown)=>({items:[item],page:1,limit:20,total:1})
test('series schedule discriminates allowed modes/count/interval/policy and forbids recurring external reference',()=>{
 assert.equal(assignmentInputSchema.safeParse(input).success,true)
 assert.equal(assignmentInputSchema.safeParse({...input,schedule:{mode:'afterCompletion',total:3,firstDate:'2027-01-15',timeZone:'UTC',earlyOpeningDays:2,intervalDays:7}}).success,true)
 assert.equal(assignmentInputSchema.safeParse({...input,schedule:{...input.schedule,missedPolicy:'pause'}}).success,true)
 for(const candidate of [{...input,schedule:{...input.schedule,missedPolicy:'unknown'}},{...input,schedule:{...input.schedule,total:1}},{...input,schedule:{...input.schedule,intervalDays:366}},{...input,source:{kind:'EXTERNAL',title:'Synthetic',url:'https://example.com',sourceNote:''}}]){
  assert.equal(assignmentInputSchema.safeParse(candidate).success,false)
 }
})
test('recurring assignment create/list strict receipt projects authoritative next dates and mode/interval',async()=>{
 globalThis.fetch=async(_url,init)=>{if(init?.method==='POST'){assert.deepEqual(JSON.parse(String(init.body)),input);return response({assignment:psych},201)}return response(page(psych))}
 assert.equal((await createAssignment(actor,card,input)).schedule.mode,'calendar');assert.equal((await getPsychAssignments(actor,card,1)).items[0].schedule.mode,'calendar')
 globalThis.fetch=async()=>response(page(clientSummary));assert.equal((await getClientAssignments(client,member,1)).items[0].schedule.mode,'calendar')
 globalThis.fetch=async()=>response({assignment:{...psych,schedule:{...schedule,intervalDays:6}}});await assert.rejects(createAssignment(actor,card,input),ProtocolError)
 globalThis.fetch=async()=>response(page({...summary,schedule:{...schedule,completed:2,availability:'ENDED_WITH_MISSES',nextOccurrenceId:null,nextPlannedDate:null,nextOpensOn:null}}));await assert.rejects(getClientAssignments(client,member,1),ProtocolError)
 globalThis.fetch=async()=>response(page({...clientSummary,schedule:{...clientSchedule,availability:'CLOSED',nextOccurrenceId:null,nextPlannedDate:null,nextOpensOn:null}}));assert.equal((await getClientAssignments(client,member,1)).items[0].schedule.availability,'CLOSED')
})
test('occurrence list/detail exact client/psych paths, distinct submitted count and actual date',async()=>{
 const signal=new AbortController().signal,paths:string[]=[]
 globalThis.fetch=async(url,init)=>{
  const path=String(url);paths.push(path);const h=new Headers(init?.headers)
  assert.equal(init?.signal,signal);assert.equal(init?.cache,'no-store');assert.equal(init?.redirect,'error');assert.equal(init?.referrerPolicy,'no-referrer')
  if(path.includes('/psychologist/')){assert.equal(h.get('X-Expected-Psychologist-Id'),actor);return response(psychList)}
  assert.equal(h.get('X-Expected-Client-Id'),client)
  return path.endsWith(occurrenceId)?response({occurrence:{...current,content}}):response(clientList)
 }
 await getClientOccurrences(client,member,assignment,signal);await getClientOccurrence(client,member,assignment,occurrenceId,signal);await getPsychOccurrences(actor,card,assignment,signal)
 assert.deepEqual(paths,['/api/v1/client/memberships/'+member+'/assignments/'+assignment+'/occurrences','/api/v1/client/memberships/'+member+'/assignments/'+assignment+'/occurrences/'+occurrenceId,'/api/v1/psychologist/client-cards/'+card+'/assignments/'+assignment+'/occurrences'])
 const finished={id:first.id,plannedDate:null,opensOn:null,status:'SUBMITTED',submittedAt:createdAt,completedOn:'2026-12-30'}
 globalThis.fetch=async()=>response({items:[finished,project(second)],nextOccurrenceId:next})
 assert.equal((await getClientOccurrences(client,member,assignment)).items[0].completedOn,'2026-12-30')
})
test('strict occurrence wire rejects duplicate slot/history, mismatched counts, non-current content and leaked private data',async()=>{
 for(const invalid of [{...list,items:[first,{...second,id:first.id}]},{...list,completed:1},{...list,nextOccurrenceId:randomUUID()},{...list,items:[first,{...second,status:'AVAILABLE'}]},{...list,items:[{...first,answers:[]},second]}]){
  globalThis.fetch=async()=>response(invalid);await assert.rejects(getClientOccurrences(client,member,assignment),ProtocolError)
 }
 globalThis.fetch=async()=>response({occurrence:{...second,content}});await assert.rejects(getClientOccurrence(client,member,assignment,next),ProtocolError)
 globalThis.fetch=async()=>response({occurrence:{...first,content}});await assert.rejects(getClientOccurrence(client,member,assignment,next),ProtocolError)
})
test('slot-specific attempt APIs preserve exact slot identity and reject wrong-slot response',async()=>{
 const slot={occurrenceId,slotNo:1},signal=new AbortController().signal,paths:Array<[string,string|undefined]>=[]
 globalThis.fetch=async(url,init)=>{
  const path=String(url);paths.push([path,init?.method]);assert.equal(init?.signal,signal)
  if(path.includes('/psychologist/')){const {position:unused,...rest}=submitted;void unused;return response({attempt:{...rest,answers,content:{title:content.title,instructions:content.instructions,questions:content.questions}}})}
  assert.equal(new Headers(init?.headers).get('X-Expected-Client-Id'),client)
  if(path.endsWith('/submit'))return response({attempt:withoutSlot(submitted)})
  if(init?.method==='PATCH'){assert.deepEqual(JSON.parse(String(init.body)),{expectedRevision:1,position:0,answers});return response({attempt:withoutSlot(saved)})}
  return response({attempt:withoutSlot(draft)})
 }
 await getClientAttempt(client,member,assignment,signal,slot);await startClientAttempt(client,member,assignment,signal,slot)
 await saveClientAttempt(client,member,assignment,{expectedRevision:1,position:0,answers},signal,slot);await submitClientAttempt(client,member,assignment,2,signal,slot);await getPsychSubmittedAttempt(actor,card,assignment,signal,slot)
 const c='/api/v1/client/memberships/'+member+'/assignments/'+assignment+'/occurrences/'+occurrenceId+'/attempt'
 assert.deepEqual(paths,[[c,'GET'],[c,'POST'],[c,'PATCH'],[c+'/submit','POST'],['/api/v1/psychologist/client-cards/'+card+'/assignments/'+assignment+'/occurrences/'+occurrenceId+'/attempt',undefined]])
 globalThis.fetch=async()=>response({attempt:{...draft,occurrenceId:next,slotNo:2}})
 await assert.rejects(getClientAttempt(client,member,assignment,signal,slot),ProtocolError)
 globalThis.fetch=async()=>response({error:{code:'OCCURRENCE_NOT_CURRENT'}},409)
 await assert.rejects(getClientAttempt(client,member,assignment,signal,slot),e=>e instanceof ApiError&&e.code==='OCCURRENCE_NOT_CURRENT')
})
