import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {test,afterEach} from 'node:test'
import {compatiblePlan} from '../src/features/manage-assignments/model/seriesProgress.ts'
import {ApiError,ProtocolError} from '../src/shared/api/http.ts'
import {createAssignment,confirmContinuation,continuationSource,previewContinuation} from '../src/entities/assignment/index.ts'
import {clientSchema,psychSchema} from '../src/entities/assignment/model/schemas.ts'
import {emptyFields,continuationDraft,verifiedContinuation} from '../src/features/manage-assignments/model/continuation.ts'

const scope={actorId:randomUUID(),cardId:randomUUID(),assignmentId:randomUUID()}
const me={user:{id:scope.actorId,role:'PSYCHOLOGIST',email:'synthetic@example.org',displayName:'Synthetic'}}
const path='/api/v1/psychologist/client-cards/'+scope.cardId+'/assignments/'+scope.assignmentId+'/continuations/'
const extend={kind:'EXTEND',expectedTotal:10,additionalSlots:5} as const
const schedule={mode:'calendar',firstDate:'2027-04-06',total:5,intervalDays:7,timeZone:'UTC',missedPolicy:'pause',earlyOpeningDays:2} as const
const start={kind:'NEW',expectedTotal:10,schedule,resultVisibility:'SCORES_ONLY'} as const
const preview={previewHash:'a'.repeat(64),previousTotal:10,total:15,nextPlannedDate:'2027-04-06',nextOpensOn:'2027-04-04'}
const confirmation={clientRequestId:randomUUID(),previewHash:preview.previewHash}
const receipt={kind:'EXTEND',sourceAssignmentId:scope.assignmentId,assignmentId:scope.assignmentId,previousTotal:10,total:15}
const signal=new AbortController().signal
const original=globalThis.fetch
afterEach(()=>{globalThis.fetch=original})
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status})

test('an open series can grow after the prior total has been completed',()=>{
  assert.equal(compatiblePlan(10,{total:15,completed:10}),true)
  assert.equal(compatiblePlan(10,{total:15,completed:9}),false)
  assert.equal(compatiblePlan(10,{total:9,completed:9}),false)
  assert.equal(compatiblePlan(10,{total:10,completed:2}),true)
})

test('create replay accepts a larger plan only with matching original total',async()=>{
  const source={kind:'BUILT_IN',versionId:randomUUID(),resultVisibility:'SCORES_ONLY'} as const
  const input={clientRequestId:randomUUID(),schedule,source}
  const assignment={id:scope.assignmentId,cardId:scope.cardId,protocolVersionId:randomUUID(),stageId:randomUUID(),
    createdAt:'2027-04-05T00:00:00.000Z',source:{...source,versionNumber:1,title:'Synthetic'},
    schedule:{...schedule,total:7,availability:'COMPLETED',completed:7,cancelled:0,opensOn:'2027-04-04',
      nextOccurrenceId:null,nextPlannedDate:null,nextOpensOn:null}}
  const replay=()=>createAssignment(scope.actorId,scope.cardId,input)
  globalThis.fetch=async()=>json({assignment,originalTotal:5})
  assert.equal((await replay()).schedule.total,7)
  for(const originalTotal of [undefined,4,7]){
    globalThis.fetch=async()=>json({assignment,originalTotal})
    await assert.rejects(replay,ProtocolError)
  }
})

test('only psychologist completed recurring rows with unused server metadata allow continuation',()=>{
  const source={kind:'BUILT_IN',title:'Synthetic',versionId:randomUUID(),versionNumber:1}
  const item={id:scope.assignmentId,createdAt:'2027-04-05T00:00:00.000Z',source,
    schedule:{...schedule,availability:'COMPLETED',completed:5,cancelled:0,opensOn:'2027-04-04',nextOccurrenceId:null,nextPlannedDate:null,nextOpensOn:null}}
  const base={...item,cardId:scope.cardId,protocolVersionId:randomUUID(),stageId:randomUUID()}
  const psych={...source,resultVisibility:'AFTER_REVIEW'}
  const metadata={templateKind:'SCORED',continuationUsed:false}
  const assigned={...base,source:{...psych,...metadata}}
  assert.equal(continuationSource(psychSchema.parse(assigned))?.templateKind,'SCORED')
  assert.equal(continuationSource(psychSchema.parse({...base,source:psych})),null)
  assert.equal(continuationSource(psychSchema.parse({...base,source:{...assigned.source,continuationUsed:true}})),null)
  assert.equal(clientSchema.safeParse({...item,source:{...source,...metadata}}).success,false)
  assert.equal(psychSchema.safeParse({...base,source:{...psych,continuationUsed:false}}).success,false)
  assert.equal(psychSchema.safeParse({...assigned,source:{...assigned.source,resultVisibility:'FULL'}}).success,false)
  for(const status of ['FINISHED','ENDED_WITH_MISSES']){
    const changed={...item.schedule,availability:status,completed:4,...(status==='FINISHED'?{finishedAt:item.createdAt}:{})}
    assert.equal(psychSchema.safeParse({...assigned,schedule:changed}).success,false)
    assert.equal(continuationSource(psychSchema.parse({...base,source:psych,schedule:changed})),null)
  }
})

test('extension preserves source settings and NEW demands explicit compatible controls',()=>{
  const fields={...emptyFields,date:schedule.firstDate,mode:'calendar',early:'2',timeZone:'UTC',interval:'7',total:'5',missedPolicy:'pause',visibility:'SCORES_ONLY'}
  assert.deepEqual(continuationDraft('EXTEND',10,'SCORED',{...fields,additional:'5'}),extend)
  for(const additional of ['','0','-1','1.5','51'])assert.equal(continuationDraft('EXTEND',10,'SCORED',{...fields,additional}),null)
  assert.equal(continuationDraft('EXTEND',60,'UNSCORED',{...fields,additional:'1'}),null)
  assert.deepEqual(continuationDraft('NEW',10,'SCORED',fields),start)
  assert.equal(continuationDraft('NEW',10,'UNSCORED',fields),null)
  for(const invalid of [{total:'1'},{total:'61'},{date:'2027-02-29'},{missedPolicy:''},{visibility:'FULL'},{early:''},{mode:'single'},{interval:'366'}]){
    assert.equal(continuationDraft('NEW',10,'SCORED',{...fields,...invalid}),null)
  }
  const completion=continuationDraft('NEW',60,'UNSCORED',{...fields,visibility:'FULL',mode:'afterCompletion'})
  assert.ok(completion?.kind==='NEW'&&!('missedPolicy' in completion.schedule))
})

test('verified preview and confirmation use scoped, uncached POST, expected actor and a fresh session before and after',async()=>{
  const calls:string[]=[]
  globalThis.fetch=async(url,init)=>{
    const endpoint=String(url)
    calls.push(endpoint)
    assert.equal(init?.signal,signal)
    assert.equal(init?.credentials,'include')
    assert.equal(init?.cache,'no-store')
    if(endpoint==='/api/v1/auth/me')return json(me)
    assert.equal(init?.method,'POST')
    assert.equal(init.redirect,'error')
    assert.equal(init.referrerPolicy,'no-referrer')
    assert.equal(new Headers(init.headers).get('X-Expected-Psychologist-Id'),scope.actorId)
    const checking=endpoint===path+'preview'
    assert.deepEqual(JSON.parse(String(init.body)),checking?extend:{...extend,...confirmation})
    return checking?json(preview):json(receipt,201)
  }
  assert.deepEqual(await verifiedContinuation(scope,extend,signal),preview)
  assert.deepEqual(await verifiedContinuation(scope,{...extend,...confirmation},signal),receipt)
  assert.deepEqual(calls,['/api/v1/auth/me',path+'preview','/api/v1/auth/me','/api/v1/auth/me',path+'confirm','/api/v1/auth/me'])
})

test('strict preview and receipt reject stale totals, date drift, foreign assignments, wrong kind and extra fields',async()=>{
  for(const bad of [{previousTotal:9},{total:14},{previewHash:'wrong'},{nextOpensOn:'2027-04-07'},{scores:[]}]){
    globalThis.fetch=async()=>json({...preview,...bad})
    await assert.rejects(previewContinuation(scope,extend,signal),ProtocolError)
  }
  globalThis.fetch=async()=>json({...preview,total:5,nextPlannedDate:'2027-04-07'})
  await assert.rejects(previewContinuation(scope,start,signal),ProtocolError)
  for(const bad of [{assignmentId:randomUUID()},{sourceAssignmentId:randomUUID()},{previousTotal:9},{total:10},{kind:'NEW'},{answers:[]}]){
    globalThis.fetch=async()=>json({...receipt,...bad})
    await assert.rejects(confirmContinuation(scope,{...extend,...confirmation},signal),ProtocolError)
  }
  globalThis.fetch=async()=>json({...receipt,kind:'NEW',total:5})
  await assert.rejects(confirmContinuation(scope,{...start,...confirmation},signal),ProtocolError)
})

test('lost response and conflicts never auto-retry, explicit retry preserves the full command',async()=>{
  const bodies:string[]=[]
  const created={...receipt,kind:'NEW',assignmentId:randomUUID(),total:5}
  const command={...start,...confirmation}
  globalThis.fetch=async(_url,init)=>{
    bodies.push(String(init?.body))
    if(bodies.length===1)throw new TypeError('Synthetic network failure')
    if(bodies.length===2)return json(created)
    return json({error:{code:'ASSIGNMENT_CONFLICT'}},409)
  }
  await assert.rejects(confirmContinuation(scope,command,signal),TypeError)
  assert.equal(bodies.length,1)
  assert.deepEqual(await confirmContinuation(scope,command,signal),created)
  assert.equal(bodies[0],bodies[1])
  await assert.rejects(confirmContinuation(scope,command,signal),err=>err instanceof ApiError&&err.status===409)
  assert.equal(bodies.length,3)
})

test('actor mismatch and retirement before confirm or after preview fail closed',async()=>{
  const other={user:{...me.user,id:randomUUID()}}
  const switched=(err:unknown)=>err instanceof ApiError&&err.code==='SESSION_CHANGED'
  globalThis.fetch=async url=>{assert.equal(String(url),'/api/v1/auth/me');return json(other)}
  await assert.rejects(verifiedContinuation(scope,{...extend,...confirmation},signal),switched)
  let reads=0
  globalThis.fetch=async url=>String(url)===path+'preview'?json(preview):json(++reads===1?me:other)
  await assert.rejects(verifiedContinuation(scope,extend,signal),switched)
  const controller=new AbortController()
  globalThis.fetch=async url=>{assert.equal(String(url),'/api/v1/auth/me');controller.abort();return json(me)}
  await assert.rejects(verifiedContinuation(scope,{...extend,...confirmation},controller.signal),{name:'AbortError'})
})
