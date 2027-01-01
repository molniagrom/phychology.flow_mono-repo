import assert from 'node:assert/strict'
import {test,afterEach} from 'node:test'
import {randomUUID} from 'node:crypto'
import {clientHistorySchema,ownerHistorySchema,readResultHistory,historyLastPage} from '../src/entities/result-history/index.ts'
import {loadVerifiedHistory} from '../src/features/result-history/model/historyAccess.ts'
import {ApiError,ProtocolError} from '../src/shared/api/http.ts'
const uid=()=>randomUUID(),actorId=uid(),cardId=uid(),membershipId=uid()
const attemptId=uid()
const base={source:'BUILT_IN',recordId:attemptId,attemptId,assignmentId:uid(),occurrenceId:uid(),slotNo:1,mode:'single',date:'2026-12-29',submittedAt:'2026-12-30T00:00:00Z',protocol:{versionId:uid(),title:'Synthetic protocol'},stage:{id:uid(),title:'Synthetic stage'},test:{versionId:uid(),templateId:uid(),versionNumber:2,title:'Synthetic form'}}
const scales=[{scaleId:uid(),aggregation:'SUM',status:'COMPLETE',value:'0.00'},{scaleId:uid(),aggregation:'PERCENT',status:'INCOMPLETE',value:null}]
const {slotNo:ownerSlot,...clientBase}=base;void ownerSlot
const client={...clientBase,result:{status:'SCORED',scales}}
const owner={...base,result:{status:'SCORED',scales,released:false,visibility:'AFTER_REVIEW'}}
const page=(items:unknown[])=>({items,page:1,limit:20,total:items.length})
const original=globalThis.fetch
afterEach(()=>{globalThis.fetch=original})
test('strict role-specific history distinguishes zero/incomplete/unscored and rejects hidden/leaked fields',()=>{
 assert.equal(clientHistorySchema.safeParse(page([client])).success,true)
 assert.equal(ownerHistorySchema.safeParse(page([owner])).success,true)
 assert.equal(clientHistorySchema.safeParse(page([owner])).success,false)
 assert.equal(clientHistorySchema.safeParse(page([{...base,result:{status:'AWAITING_REVIEW'}}])).success,false)
 assert.equal(clientHistorySchema.safeParse(page([{...clientBase,result:{status:'UNSCORED'}}])).success,true)
 assert.equal(clientHistorySchema.safeParse(page([{...client,answers:[]}])).success,false)
 assert.equal(clientHistorySchema.safeParse(page([client,client])).success,false)
 assert.equal(clientHistorySchema.safeParse(page([{...client,slotNo:2}])).success,false)
})
test('history exact owned GET paths, page and expected role headers; no hidden local data',async()=>{
 globalThis.fetch=async(url,init)=>{
  assert.equal(init?.cache,'no-store')
  const psych=String(url).includes('/psychologist/')
  assert.match(String(url),new RegExp((psych?cardId:membershipId)+'/results\\?page=1&limit=20$'))
  assert.equal(new Headers(init?.headers).get(psych?'X-Expected-Psychologist-Id':'X-Expected-Client-Id'),actorId)
  return new Response(JSON.stringify(page(psych?[owner]:[])))
 }
 assert.equal((await readResultHistory({role:'CLIENT',actorId,membershipId},1)).total,0)
 assert.equal((await readResultHistory({role:'PSYCHOLOGIST',actorId,cardId},1)).total,1)
 globalThis.fetch=async()=>new Response(JSON.stringify({...page([client]),page:2}))
 await assert.rejects(readResultHistory({role:'CLIENT',actorId,membershipId},1),ProtocolError)
})
test('post-response actor verification discards history after cookie switch',async()=>{
 globalThis.fetch=async(url)=>{
  if(String(url).includes('/results?'))return new Response(JSON.stringify(page([owner])))
  return new Response(JSON.stringify({user:{id:uid(),displayName:'Synthetic other',email:'other@example.test',role:'PSYCHOLOGIST'}}))
 }
 await assert.rejects(loadVerifiedHistory({role:'PSYCHOLOGIST',actorId,cardId},1,new AbortController().signal),e=>e instanceof ApiError&&e.code==='SESSION_CHANGED')
})
test('history page uses actual role-filtered total when data shrinks',()=>{
 const response=clientHistorySchema.parse({items:[],page:2,limit:20,total:1})
 assert.equal(historyLastPage(response.total,response.limit),1)
 assert.equal(historyLastPage(0),1)
 assert.equal(historyLastPage(21),2)
 assert.equal(historyLastPage(Number.MAX_SAFE_INTEGER),10000)
})