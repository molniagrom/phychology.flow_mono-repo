import test from 'node:test'
import assert from 'node:assert/strict'
import {emptyIntake,intakeAnswersSchema,isIntakeComplete,clientIntakeSchema,ownerIntakeSchema,intakeSaveSchema} from '../src/entities/intake/model/schemas.ts'
import {getClientIntake,saveClientIntake,submitClientIntake,getOwnerIntake} from '../src/entities/intake/api/intakeApi.ts'
const actor='00000000-0000-4000-8000-000000000001',member='00000000-0000-4000-8000-000000000002'
const complete={q1:'Synthetic',q2:0,q3:100,q4:'NOT_APPLICABLE' as const,q5:'NOT_APPLICABLE' as const,q6:0,q7:'Example',q8:['A','B','C'] as [string,string,string]}
test('intake separates zero, missing and paired explicit N/A, requires exactly three principles',()=>{
 assert.equal(isIntakeComplete(complete),true)
 assert.equal(isIntakeComplete({...complete,q2:null}),false)
 assert.equal(isIntakeComplete({...complete,q1:'   '}),false)
 assert.equal(intakeAnswersSchema.safeParse({...complete,q5:0}).success,false)
 assert.equal(intakeAnswersSchema.safeParse({...complete,q6:101}).success,false)
 assert.equal(intakeAnswersSchema.safeParse({...complete,q8:['A','B']}).success,false)
 assert.equal(intakeAnswersSchema.safeParse({...complete,q1:'\u0000'}).success,false)
 assert.equal(intakeSaveSchema.safeParse({schemaVersion:1,expectedRevision:0,position:0,answers:emptyIntake()}).success,false)
})
test('role-specific strict projection rejects owner drafts with answers or metadata',()=>{
 assert.equal(ownerIntakeSchema.safeParse({schemaVersion:1,status:'DRAFT',answers:null,submittedAt:null}).success,true)
 assert.equal(ownerIntakeSchema.safeParse({schemaVersion:1,status:'DRAFT',answers:complete,submittedAt:null}).success,false)
 assert.equal(ownerIntakeSchema.safeParse({schemaVersion:1,status:'DRAFT',answers:null,submittedAt:null,revision:1}).success,false)
 assert.equal(clientIntakeSchema.safeParse({schemaVersion:1,status:'NOT_STARTED',revision:0,position:1,answers:emptyIntake(),submittedAt:null}).success,true)
 assert.equal(clientIntakeSchema.safeParse({schemaVersion:1,status:'NOT_STARTED',revision:0,position:1,answers:complete,submittedAt:null}).success,false)
})
test('intake transport exact scope and CAS receipt, never caches answers',async()=>{
 const original=globalThis.fetch
 const calls:{url:string;init?:RequestInit}[]=[]
 const initial={schemaVersion:1,status:'NOT_STARTED',revision:0,position:1,answers:emptyIntake(),submittedAt:null}
 const draft={schemaVersion:1,status:'DRAFT',revision:1,position:8,answers:complete,submittedAt:null}
 const terminal={...draft,status:'SUBMITTED',revision:2,submittedAt:'2026-01-01T00:00:00.000Z'}
 const responses=[initial,draft,terminal,{schemaVersion:1,status:'DRAFT',answers:null,submittedAt:null}]
 globalThis.fetch=async(input,init)=>{calls.push({url:String(input),init});return Response.json(responses.shift())}
 try{
  await getClientIntake(actor,member)
  await saveClientIntake(actor,member,{schemaVersion:1,expectedRevision:0,position:8,answers:complete})
  await submitClientIntake(actor,member,1)
  await getOwnerIntake(actor,member)
  assert.deepEqual(calls.map(c=>c.init?.method),['GET','PATCH','POST',undefined])
  assert.equal(calls[0].url,'/api/v1/client/memberships/'+member+'/intake')
  assert.equal(calls[2].url, calls[0].url+'/submit')
  assert.equal(calls[3].url,'/api/v1/psychologist/client-cards/'+member+'/intake')
  assert.equal(new Headers(calls[1].init?.headers).get('X-Expected-Client-Id'),actor)
  assert.equal(new Headers(calls[3].init?.headers).get('X-Expected-Psychologist-Id'),actor)
  assert.equal(calls.every(c=>c.init?.cache==='no-store'&&c.init?.redirect==='error'),true)
  assert.equal(JSON.parse(String(calls[1].init?.body)).answers.q2,0)
 }finally{globalThis.fetch=original}
})
