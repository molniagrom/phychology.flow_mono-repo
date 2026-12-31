import assert from 'node:assert/strict'
import {test,afterEach} from 'node:test'
import {randomUUID} from 'node:crypto'
import {QueryClient} from '@tanstack/react-query'
import {lockStateSchema,lockPreferenceSchema,lockPreferenceUpdateSchema,unlockInputSchema} from '../src/entities/psychologist-lock/model/schemas.ts'
import {getLockState,lockSession,reportActivity,unlockSession,getLockPreference,saveLockPreference} from '../src/entities/psychologist-lock/api/lockApi.ts'
import {checkDelay,shouldReportActivity,deadlineFromServer} from '../src/features/psychologist-settings/model/lockTiming.ts'
import {retirePsychologistCache} from '../src/features/psychologist-settings/model/lockCache.ts'
const original=globalThis.fetch
afterEach(()=>{globalThis.fetch=original})
const actor=randomUUID(),challenge='fictional-challenge'
const unlocked={state:'UNLOCKED',serverNow:'2026-12-30T00:00:00.000Z',mode:'OFF',lockedAt:null,idleDeadline:null,lockChallenge:null}
const locked={state:'LOCKED',serverNow:'2026-12-30T00:00:00.000Z',mode:'OFF',lockedAt:null,idleDeadline:null,lockChallenge:challenge}
test('strict lock status excludes identity and unsupported immediate, distinguishes neutral locked challenge',()=>{
 assert.ok(lockStateSchema.safeParse(unlocked).success)
 assert.ok(lockStateSchema.safeParse(locked).success)
 for(const bad of [{...locked,actorId:actor},{...locked,lockChallenge:null},{...unlocked,mode:'IMMEDIATE'},{...unlocked,mode:'MIN_1'},{...unlocked,lockChallenge:challenge}])assert.equal(lockStateSchema.safeParse(bad).success,false)
 assert.equal(lockPreferenceSchema.safeParse({autoLockMode:'OFF',revision:1,email:'synthetic@example.invalid'}).success,false)
 assert.equal(lockPreferenceUpdateSchema.safeParse({expectedRevision:1,autoLockMode:'IMMEDIATE'}).success,false)
 assert.equal(unlockInputSchema.parse({lockChallenge:challenge,password:'  raw  '}).password,'  raw  ')
})
test('neutral bootstrap and unlock omit actor, guarded mode/lock/activity include it and exact bodies',async()=>{
 let count=0
 globalThis.fetch=async(url,init)=>{
  const path=String(url),headers=new Headers(init?.headers)
  assert.equal(init?.credentials,'include');assert.equal(init?.cache,'no-store');assert.equal(init?.redirect,'error');assert.equal(init?.referrerPolicy,'no-referrer')
  count++
  if(path.endsWith('/lock-state')){assert.equal(headers.get('X-Expected-Psychologist-Id'),count===1?null:actor);return new Response(JSON.stringify(locked))}
  if(path.endsWith('/unlock')){assert.equal(headers.get('X-Expected-Psychologist-Id'),null);assert.deepEqual(JSON.parse(String(init?.body)),{lockChallenge:challenge,password:'  raw  '});return new Response(JSON.stringify(unlocked))}
  assert.equal(headers.get('X-Expected-Psychologist-Id'),actor)
  if(path.endsWith('/settings')){
   if(init?.method==='PATCH')assert.deepEqual(JSON.parse(String(init.body)),{expectedRevision:1,autoLockMode:'MIN_5'})
   return new Response(JSON.stringify({autoLockMode:init?.method==='PATCH'?'MIN_5':'OFF',revision:init?.method==='PATCH'?2:1}))
  }
  assert.equal(init?.method,'POST');assert.equal(init?.body,'{}')
  return new Response(JSON.stringify(path.endsWith('/lock')?locked:unlocked))
 }
 await getLockState();await getLockState(undefined,actor);await unlockSession(challenge,'  raw  ');await lockSession(actor);await reportActivity(actor);await getLockPreference(actor);await saveLockPreference(actor,1,'MIN_5')
 assert.equal(count,7)
})
test('status polling is not activity; near deadline meaningful input is not lost by throttle',()=>{
 const now=1000,date=(ms:number)=>now+ms
 assert.equal(deadlineFromServer({state:'UNLOCKED',mode:'MIN_1',serverNow:'2026-12-30T00:00:00.000Z',lockedAt:null,idleDeadline:'2026-12-30T00:00:30.000Z',lockChallenge:null},500),30500)
 assert.equal(checkDelay('OFF',null,now),30000)
 assert.equal(checkDelay('MIN_1',date(4000),now),4000)
 assert.equal(checkDelay('MIN_1',date(-100),now),1000)
 assert.equal(shouldReportActivity('OFF',null,now,0),false)
 assert.equal(shouldReportActivity('MIN_1',date(45000),now,now-1000),false)
 assert.equal(shouldReportActivity('MIN_1',date(1500),now,now-1000),true)
})
test('hard retire removes only psychologist session and data, not admin/client caches',()=>{
 const client=new QueryClient(),keys=[['session','me'],['psychologist','client-cards',actor],['psychologist','test-templates',actor],['admin','session'],['client','session']]
 keys.forEach(key=>client.setQueryData(key,{marker:key[0]}))
 retirePsychologistCache(client)
 assert.equal(client.getQueryData(keys[0]),undefined)
 assert.equal(client.getQueryData(keys[1]),undefined)
 assert.equal(client.getQueryData(keys[2]),undefined)
 assert.deepEqual(client.getQueryData(keys[3]),{marker:'admin'})
 assert.deepEqual(client.getQueryData(keys[4]),{marker:'client'})
 client.clear()
})
