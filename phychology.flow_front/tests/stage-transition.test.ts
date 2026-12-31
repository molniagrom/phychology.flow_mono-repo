import assert from 'node:assert/strict'
import {test,afterEach} from 'node:test'
import {randomUUID} from 'node:crypto'
import {stageTransitionContextSchema,stageTransitionInputSchema,stageTransitionReceiptSchema} from '../src/entities/stage-transition/model/schemas.ts'
import {getStageTransition,confirmStageTransition} from '../src/entities/stage-transition/api/stageTransitionApi.ts'
import {loadVerifiedStageContext} from '../src/features/manage-stage-transition/model/stageTransitionAccess.ts'
import {ApiError,ProtocolError} from '../src/shared/api/http.ts'
const id=()=>randomUUID(),actorId=id(),cardId=id(),protocolVersionId=id(),fromStageId=id(),toStageId=id()
const scope={actorId,cardId,protocolVersionId},at='2026-12-30T12:00:00.000Z'
const context={protocolVersionId,currentStageId:fromStageId,stageRevision:1,stages:[{id:fromStageId,title:'Synthetic A',position:1},{id:toStageId,title:'Synthetic B',position:2}],recommendations:[]}
const input={clientRequestId:id(),expectedStageRevision:1,targetStageId:toStageId}
const receipt={id:id(),protocolVersionId,fromStageId,toStageId,fromRevision:1,toRevision:2,changedAt:at}
const card={id:cardId,number:1,createdAt:at,protocolVersionId,protocolVersionNumber:1,protocolTitle:'Synthetic protocol',stageId:fromStageId,stageTitle:'Synthetic A',pseudonym:'Fictional',invitation:{id:id(),status:'CONSUMED',createdAt:at,expiresAt:'2027-01-03T12:00:00.000Z',revokedAt:null,consumedAt:at}}
const user={id:actorId,displayName:'Synthetic',email:'synthetic@example.invalid',role:'PSYCHOLOGIST'}
const before=globalThis.fetch
afterEach(()=>{globalThis.fetch=before})
test('stage context is exact, contiguous and stage-only, no inferred recommendations or clinical data',()=>{
 assert.ok(stageTransitionContextSchema.safeParse(context).success)
 for(const bad of [{...context,stageRevision:0},{...context,currentStageId:id()},{...context,recommendations:[{title:'fake'}]},{...context,stages:[context.stages[0],{...context.stages[1],position:3}]},{...context,actorId}])assert.equal(stageTransitionContextSchema.safeParse(bad).success,false)
 assert.equal(stageTransitionInputSchema.safeParse({...input,recommendations:[]}).success,false)
 assert.equal(stageTransitionReceiptSchema.safeParse({...receipt,toRevision:3}).success,false)
 assert.equal(stageTransitionReceiptSchema.safeParse({...receipt,toStageId:fromStageId}).success,false)
})
test('stage GET/POST scope exact owner card, no cache and no automatic retry; original receipt replay allowed',async()=>{
 let calls=0
 globalThis.fetch=async(url,init)=>{
  calls++;assert.match(String(url),new RegExp(cardId+'/stage-transition$'))
  assert.equal(new Headers(init?.headers).get('X-Expected-Psychologist-Id'),actorId)
  assert.equal(init?.cache,'no-store');assert.equal(init?.redirect,'error');assert.equal(init?.referrerPolicy,'no-referrer')
  if(init?.method==='POST'){assert.deepEqual(JSON.parse(String(init.body)),input);return new Response(JSON.stringify({transition:receipt}),{status:calls===2?201:200})}
  return new Response(JSON.stringify(context))
 }
 assert.deepEqual(await getStageTransition(actorId,cardId),context)
 assert.deepEqual(await confirmStageTransition(actorId,cardId,input,{protocolVersionId,fromStageId}),receipt)
 assert.deepEqual(await confirmStageTransition(actorId,cardId,input,{protocolVersionId,fromStageId}),receipt)
 assert.equal(calls,3)
 globalThis.fetch=async()=>new Response(JSON.stringify({transition:{...receipt,toStageId:id()}}),{status:201})
 await assert.rejects(confirmStageTransition(actorId,cardId,input,{protocolVersionId,fromStageId}),ProtocolError)
})
test('fresh actor and exact connected card are verified around read, old actor or stage mismatch is not rendered',async()=>{
 let checks=0,wrong=false,moved=false
 globalThis.fetch=async(url)=>{
  if(String(url).endsWith('/auth/me')){checks++;return new Response(JSON.stringify({user:{...user,id:wrong&&checks===2?id():actorId}}))}
  if(String(url).endsWith('/stage-transition'))return new Response(JSON.stringify(context))
  return new Response(JSON.stringify({card:moved?{...card,stageId:toStageId,stageTitle:'Synthetic B'}:card}))
 }
 assert.deepEqual(await loadVerifiedStageContext(scope),context);assert.equal(checks,2)
 checks=0;wrong=true;await assert.rejects(loadVerifiedStageContext(scope),(error:unknown)=>error instanceof ApiError&&error.code==='SESSION_CHANGED')
 checks=0;wrong=false;moved=true;await assert.rejects(loadVerifiedStageContext(scope),ProtocolError)
})
