import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {afterEach,test} from 'node:test'
import {ApiError,ProtocolError} from '../src/shared/api/http.ts'
import {decideOccurrence,getClientOccurrences,getPsychOccurrences,occurrenceDecisionInputSchema} from '../src/entities/occurrence/index.ts'
import {getClientAssignments} from '../src/entities/assignment/index.ts'
const actor=randomUUID(),client=randomUUID(),card=randomUUID(),member=randomUUID(),assignment=randomUUID(),slot1=randomUUID(),slot2=randomUUID(),slot3=randomUUID(),version=randomUUID()
const now='2027-01-22T10:00:00.000Z'
const item=(id:string,slotNo:number,date:string,status:string)=>({id,slotNo,plannedDate:date,opensOn:date,nominalPlannedDate:date,nominalOpensOn:date,status,submittedAt:null,completedOn:null})
const missed=item(slot1,1,'2027-01-15','MISSED'),paused=item(slot2,2,'2027-01-22','PAUSED')
const owner=(row:ReturnType<typeof item>,canCancel=false,transferWindow:null|{earliestDate:string;latestDate:string}=null)=>({...row,decisionRevision:0,decisions:[],canCancel,transferWindow})
const pausedList={items:[missed,paused],completed:0,cancelled:0,total:2,nextOccurrenceId:slot2}
const ownerPaused={...pausedList,items:[owner(missed,true),owner(paused)]}
const original=globalThis.fetch
afterEach(()=>{globalThis.fetch=original})
const response=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status})
test('paused client projection distinguishes missed and blocked next without owner decision metadata',async()=>{
 globalThis.fetch=async()=>response({items:[],nextOccurrenceId:null})
 const list=await getClientOccurrences(client,member,assignment);assert.deepEqual(list,{items:[],nextOccurrenceId:null})
 globalThis.fetch=async()=>response(pausedList);await assert.rejects(getClientOccurrences(client,member,assignment),ProtocolError)
 globalThis.fetch=async()=>response(ownerPaused);await assert.rejects(getClientOccurrences(client,member,assignment),ProtocolError)
 assert.equal((await getPsychOccurrences(actor,card,assignment)).items[0].canCancel,true)
 globalThis.fetch=async()=>response({...ownerPaused,items:[owner({...missed,status:'AVAILABLE'},true),owner(paused)]});await assert.rejects(getPsychOccurrences(actor,card,assignment),ProtocolError)
})
test('cancel keeps original denominator and history, exact request replay and role-scoped endpoint',async()=>{
 const input={expectedRevision:0,clientRequestId:randomUUID(),kind:'CANCEL' as const}
 const decision={id:randomUUID(),revision:1,kind:'CANCEL',previousPlannedDate:missed.plannedDate,previousOpensOn:missed.opensOn,plannedDate:null,opensOn:null,createdAt:now}
 const series={...ownerPaused,items:[{...owner({...missed,status:'CANCELLED'}),decisionRevision:1,decisions:[decision]},owner({...paused,status:'AVAILABLE'})],cancelled:1}
 const calls:unknown[]=[]
 globalThis.fetch=async(url,init)=>{
  assert.equal(String(url),'/api/v1/psychologist/client-cards/'+card+'/assignments/'+assignment+'/occurrences/'+slot1+'/decision')
  assert.equal(new Headers(init?.headers).get('X-Expected-Psychologist-Id'),actor);assert.equal(init?.redirect,'error');assert.equal(init?.referrerPolicy,'no-referrer')
  calls.push(JSON.parse(String(init?.body)));return response({decision,series},calls.length===1?201:200)
 }
 const first=await decideOccurrence(actor,card,assignment,slot1,input),replayed=await decideOccurrence(actor,card,assignment,slot1,input)
 assert.equal(first.series.total,2);assert.equal(first.series.cancelled,1);assert.equal(first.series.completed,0);assert.equal(first.series.items[0].nominalPlannedDate,missed.plannedDate);assert.equal(first.decision.id,replayed.decision.id);assert.deepEqual(calls,[input,input])
})
test('transfer authoritative window/decision retains nominal and other slots, rejects mismatched history or response',async()=>{
 const next=item(slot3,3,'2027-01-29','NOT_YET_OPEN'),done={...item(slot2,2,'2027-01-22','SUBMITTED'),submittedAt:now,completedOn:'2027-01-22'}
 const input={expectedRevision:0,clientRequestId:randomUUID(),kind:'TRANSFER' as const,plannedDate:'2027-01-25'}
 const decision={id:randomUUID(),revision:1,kind:'TRANSFER',previousPlannedDate:missed.plannedDate,previousOpensOn:missed.opensOn,plannedDate:input.plannedDate,opensOn:input.plannedDate,createdAt:now}
 const doneOwner={...done,decisionRevision:0,decisions:[],canCancel:false,transferWindow:null}
 const series={items:[{...owner({...missed,plannedDate:input.plannedDate,opensOn:input.plannedDate,status:'NOT_YET_OPEN'}),decisionRevision:1,decisions:[decision]},doneOwner,owner(next)],completed:1,cancelled:0,total:3,nextOccurrenceId:slot1}
 globalThis.fetch=async()=>response({decision,series},201)
 const result=await decideOccurrence(actor,card,assignment,slot1,input);assert.equal(result.series.items[0].nominalPlannedDate,missed.plannedDate);assert.equal(result.series.items[0].plannedDate,input.plannedDate);assert.equal(result.series.items[2].plannedDate,next.plannedDate)
 globalThis.fetch=async()=>response({decision:{...decision,plannedDate:'2027-01-26'},series});await assert.rejects(decideOccurrence(actor,card,assignment,slot1,input),ProtocolError)
 globalThis.fetch=async()=>response({decision,series:{...series,items:[{...series.items[0],nominalPlannedDate:'2027-01-14'},...series.items.slice(1)]}});await assert.rejects(decideOccurrence(actor,card,assignment,slot1,input),ProtocolError)
 assert.equal(occurrenceDecisionInputSchema.safeParse({...input,plannedDate:'2027-02-30'}).success,false)
 assert.equal(occurrenceDecisionInputSchema.safeParse({...input,kind:'CANCEL'}).success,false)
})
test('failed decision does not retry automatically; same payload may be explicitly replayed',async()=>{
 const input={expectedRevision:0,clientRequestId:randomUUID(),kind:'TRANSFER' as const,plannedDate:'2027-01-25'}
 const calls:unknown[]=[]
 let status=503
 globalThis.fetch=async(_url,init)=>{calls.push(JSON.parse(String(init?.body)));return response({error:{code:status===409?'OCCURRENCE_DECISION_CONFLICT':'OCCURRENCE_TRANSFER_INVALID'}},status)}
 await assert.rejects(decideOccurrence(actor,card,assignment,slot1,input),ApiError);assert.equal(calls.length,1)
 status=429;await assert.rejects(decideOccurrence(actor,card,assignment,slot1,input),ApiError);assert.equal(calls.length,2)
 status=422;await assert.rejects(decideOccurrence(actor,card,assignment,slot1,input),e=>e instanceof ApiError&&e.code==='OCCURRENCE_TRANSFER_INVALID');assert.deepEqual(calls,[input,input,input])
})
test('assignment paused and administratively closed summaries preserve submitted count and cancellations',async()=>{
 const base={id:assignment,createdAt:now,source:{kind:'BUILT_IN',title:'Synthetic',versionId:version,versionNumber:1}}
 const schedule={mode:'calendar',total:2,firstDate:'2027-01-15',timeZone:'UTC',earlyOpeningDays:0,intervalDays:7,missedPolicy:'pause',opensOn:'2027-01-15',availability:'PAUSED',completed:0,cancelled:0,nextOccurrenceId:slot2,nextPlannedDate:'2027-01-22',nextOpensOn:'2027-01-22'}
 const page=(s:unknown)=>({items:[{...base,schedule:s}],page:1,limit:20,total:1})
 globalThis.fetch=async()=>response(page(schedule));await assert.rejects(getClientAssignments(client,member,1),ProtocolError)
 const neutral={mode:'calendar',availability:'WAITING',nextOccurrenceId:null,nextPlannedDate:null,nextOpensOn:null,submittedAt:null}
 globalThis.fetch=async()=>response(page(neutral));assert.equal((await getClientAssignments(client,member,1)).items[0].schedule.availability,'WAITING')
 globalThis.fetch=async()=>response(page({...neutral,availability:'CLOSED'}));assert.equal((await getClientAssignments(client,member,1)).items[0].schedule.availability,'CLOSED')
 globalThis.fetch=async()=>response(page({...schedule,completed:2,cancelled:1,availability:'COMPLETED',nextOccurrenceId:null,nextPlannedDate:null,nextOpensOn:null}));await assert.rejects(getClientAssignments(client,member,1),ProtocolError)
})
