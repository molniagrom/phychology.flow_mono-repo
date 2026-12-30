import {afterEach,test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {ApiError,ProtocolError} from '../src/shared/api/http.ts'
import {availableVisibility,assignmentInputSchema} from '../src/entities/assignment/index.ts'
import {readAttemptResult,releaseAttemptResult} from '../src/entities/client-attempt/index.ts'
import {loadVerifiedResult} from '../src/features/client-attempt/model/resultAccess.ts'

const assignmentId=randomUUID(),occurrenceId=randomUUID(),cardId=randomUUID(),membershipId=randomUUID()
const client={role:'CLIENT',actorId:randomUUID(),membershipId,assignmentId} as const
const psych={role:'PSYCHOLOGIST',actorId:randomUUID(),cardId,assignmentId,visibility:'AFTER_REVIEW'} as const
const clientPath='/api/v1/client/memberships/'+membershipId+'/assignments/'+assignmentId
const psychPath='/api/v1/psychologist/client-cards/'+cardId+'/assignments/'+assignmentId
const clientMe={
  client:{id:client.actorId,role:'CLIENT',credentialVersion:1,login:'CL-0123456789ABCDEF'},
  memberships:[{id:membershipId,cardId,pseudonym:'Synthetic',joinedAt:'2026-12-30T12:00:00.000Z'}],
}
const psychMe={user:{id:psych.actorId,role:'PSYCHOLOGIST',email:'synthetic@example.org',displayName:'Synthetic'}}
const zero={scaleId:randomUUID(),aggregation:'SUM',status:'COMPLETE',value:'0.00'}
const skipped={scaleId:randomUUID(),aggregation:'PERCENT',status:'INCOMPLETE',value:null}
const scored={status:'SCORED',scales:[zero,skipped]}
const signal=new AbortController().signal
const original=globalThis.fetch
afterEach(()=>{globalThis.fetch=original})
const response=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status})
const changed=(error:unknown)=>error instanceof ApiError&&error.code==='SESSION_CHANGED'

test('the selected version limits explicit visibility and the wire input excludes scoring material',()=>{
  for(const kind of ['SCORED','UNSCORED'] as const){
    for(const value of ['','SCORES_ONLY','FULL','AFTER_REVIEW','other']){
      assert.equal(availableVisibility(kind,value),value==='AFTER_REVIEW'||value===(kind==='SCORED'?'SCORES_ONLY':'FULL'))
      assert.equal(availableVisibility(undefined,value),false)
    }
  }
  const source={kind:'BUILT_IN',versionId:randomUUID(),resultVisibility:'SCORES_ONLY'}
  const input={clientRequestId:randomUUID(),source,schedule:{mode:'single',total:1,timeZone:'UTC',earlyOpeningDays:0,firstDate:'2026-12-01'}}
  assert.deepEqual(assignmentInputSchema.parse(input),input)
  assert.equal(assignmentInputSchema.safeParse({...input,source:{...source,scoringPlan:{}}}).success,false)
})

test('private reads use exact single/occurrence scope, actor headers and no-store for both roles',async()=>{
  for(const actor of [client,psych]){
    for(const recurring of [false,true]){
      const isClient=actor.role==='CLIENT'
      const path=(isClient?clientPath:psychPath)+(recurring?'/occurrences/'+occurrenceId:'')+'/attempt/result'
      const result=isClient?scored:{...scored,released:false}
      globalThis.fetch=async(url,init)=>{
        assert.equal(String(url),path)
        assert.equal(init?.method,'GET')
        assert.equal(init?.body,undefined)
        assert.equal(init?.signal,signal)
        assert.equal(init?.cache,'no-store')
        assert.equal(init?.credentials,'include')
        assert.equal(init?.referrerPolicy,'no-referrer')
        assert.equal(init?.redirect,'error')
        const headers=new Headers(init?.headers)
        assert.equal(headers.get('X-Expected-Client-Id'),isClient?actor.actorId:null)
        assert.equal(headers.get('X-Expected-Psychologist-Id'),isClient?null:actor.actorId)
        return response(result)
      }
      assert.deepEqual(await readAttemptResult({...actor,occurrenceId:recurring?occurrenceId:undefined},signal),result)
    }
  }
})

test('strict role projections distinguish zero, incomplete, unscored and hidden, rejecting extra fields and malformed values',async()=>{
  for(const valid of [{status:'AWAITING_REVIEW'},{status:'UNSCORED'},scored,{...scored,scales:[{...zero,value:'-0.01'}]}]){
    globalThis.fetch=async()=>response(valid)
    assert.deepEqual(await readAttemptResult(client,signal),valid)
  }
  for(const invalid of [
    {...scored,released:false},{...scored,answers:[]},{status:'UNSCORED',scales:[]},
    {status:'AWAITING_REVIEW',scales:[]},{status:'AWAITING_REVIEW',score:0},
    ...[[],[zero,zero],[{...zero,value:0}],[{...zero,value:'-0.00'}],[{...skipped,value:'0.00'}],
      [{...zero,aggregation:'PERCENT',value:'100.01'}],[{...skipped,missingQuestionIds:[]}],
      [{...zero,pointsMilli:[0]}]].map(scales=>({...scored,scales})),
  ]){
    globalThis.fetch=async()=>response(invalid)
    await assert.rejects(readAttemptResult(client,signal),ProtocolError)
  }
  for(const invalid of [scored,{...scored,released:false,scoringPlan:{}},{status:'AWAITING_REVIEW'}]){
    globalThis.fetch=async()=>response(invalid)
    await assert.rejects(readAttemptResult(psych,signal),ProtocolError)
  }
})

test('a delayed read cannot display data after an actor or membership change or after retirement',async()=>{
  for(const me of [{...clientMe,memberships:[]},{...clientMe,client:{...clientMe.client,id:randomUUID()}}]){
    globalThis.fetch=async url=>response(String(url)==='/api/v1/client/auth/me'?me:scored)
    await assert.rejects(loadVerifiedResult(client,signal),changed)
  }
  const controller=new AbortController()
  globalThis.fetch=async url=>{
    if(String(url)==='/api/v1/auth/me'){controller.abort();return response(psychMe)}
    return response({...scored,released:false})
  }
  await assert.rejects(loadVerifiedResult(psych,controller.signal),{name:'AbortError'})
  globalThis.fetch=async url=>response(String(url)==='/api/v1/client/auth/me'?clientMe:scored)
  assert.deepEqual(await loadVerifiedResult(client,signal),scored)
})

test('release verifies actor, sends only {}, reloads that occurrence and verifies actor again',async()=>{
  const path=psychPath+'/occurrences/'+occurrenceId+'/attempt/result'
  const calls:string[]=[]
  const scope={...psych,occurrenceId}
  globalThis.fetch=async(url,init)=>{
    calls.push(String(url))
    if(String(url)==='/api/v1/auth/me')return response(psychMe)
    if(String(url)===path)return response({...scored,released:true})
    assert.equal(init?.method,'POST')
    assert.equal(init?.body,'{}')
    assert.equal(init?.cache,'no-store')
    assert.equal(new Headers(init?.headers).get('X-Expected-Psychologist-Id'),psych.actorId)
    return response({released:true})
  }
  assert.deepEqual(await loadVerifiedResult(scope,signal,true),{...scored,released:true})
  assert.deepEqual(calls,['/api/v1/auth/me',path+'/release',path,'/api/v1/auth/me'])
  globalThis.fetch=async url=>{
    assert.equal(String(url),'/api/v1/auth/me')
    return response({user:{...psychMe.user,id:randomUUID()}})
  }
  await assert.rejects(loadVerifiedResult(scope,signal,true),changed)
  await assert.rejects(loadVerifiedResult({...scope,visibility:'SCORES_ONLY'},signal,true),ProtocolError)
  await assert.rejects(loadVerifiedResult(client,signal,true),ProtocolError)
})

test('release rejects leaked fields, never auto-retries an unknown outcome or falls back to single for malformed scope',async()=>{
  let calls=0
  globalThis.fetch=async()=>{calls++;return response({released:true,scales:[]})}
  await assert.rejects(releaseAttemptResult(psych,signal),ProtocolError)
  globalThis.fetch=async()=>{calls++;return response({},503)}
  await assert.rejects(releaseAttemptResult(psych,signal),ApiError)
  await assert.rejects(releaseAttemptResult({...psych,occurrenceId:''},signal))
  await assert.rejects(readAttemptResult({...client,occurrenceId:''},signal))
  assert.equal(calls,2)
})
