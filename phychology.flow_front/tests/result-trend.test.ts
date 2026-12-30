import assert from 'node:assert/strict'
import {test,afterEach} from 'node:test'
import {randomUUID} from 'node:crypto'
import {trendSchema,readResultTrend,type ResultTrend,type TrendSelection} from '../src/entities/result-history/index.ts'
import {trendGeometry} from '../src/features/result-history/model/trendGeometry.ts'
import {loadVerifiedTrend} from '../src/features/result-history/model/historyAccess.ts'
import {ApiError,ProtocolError} from '../src/shared/api/http.ts'
const id=()=>randomUUID(),actorId=id(),cardId=id(),membershipId=id()
const selection:TrendSelection={versionId:id(),scaleId:id(),scaleNumber:1,title:'Synthetic trend',versionNumber:2,aggregation:'SUM'}
const complete=(date:string,value:string,time='01:00:00Z')=>{const attemptId=id();return {source:'BUILT_IN' as const,recordId:attemptId,attemptId,date,submittedAt:date+'T'+time,status:'COMPLETE' as const,value}}
const a=complete('2026-12-26','0.00'),bId=id(),b={source:'BUILT_IN' as const,recordId:bId,attemptId:bId,date:'2026-12-27',submittedAt:'2026-12-27T01:00:00Z',status:'INCOMPLETE' as const,value:null},c=complete('2026-12-29','2.00'),d=complete('2026-12-29','1.00','02:00:00Z')
const data:ResultTrend={test:{versionId:selection.versionId,templateId:id(),versionNumber:selection.versionNumber,title:selection.title},scale:{scaleId:selection.scaleId,aggregation:'SUM'},items:[a,b,c,d],total:4,limit:200,truncated:false}
const original=globalThis.fetch
afterEach(()=>{globalThis.fetch=original})
test('trend geometry retains zero, breaks at missing values, same-day values remain separate',()=>{
 const plot=trendGeometry(data)
 assert.equal(plot.points.length,3)
 assert.equal(plot.points[0].value,'0.00')
 assert.equal(plot.points[1].x,plot.points[2].x)
 assert.equal(plot.segments.length,1)
 assert.equal(plot.segments[0].from.x,plot.points[1].x)
 assert.equal(trendGeometry({...data,items:[b],total:1}).points.length,0)
 const one=trendGeometry({...data,items:[a],total:1})
 assert.equal(one.points.length,1);assert.ok(Number.isFinite(one.points[0].x));assert.ok(Number.isFinite(one.points[0].y))
})
test('strict trend rejects hidden metadata, wrong chronology/duplicates and inconsistent cap',()=>{
 assert.equal(trendSchema.safeParse(data).success,true)
 assert.equal(trendSchema.safeParse({...data,items:[c,b,a,d]}).success,false)
 assert.equal(trendSchema.safeParse({...data,items:[a,a,c,d]}).success,false)
 assert.equal(trendSchema.safeParse({...data,total:5}).success,false)
 assert.equal(trendSchema.safeParse({...data,hiddenCount:2}).success,false)
 assert.equal(trendSchema.safeParse({...data,items:[{...a,answer:'secret'},b,c,d]}).success,false)
})
test('trend API expected actor, exact immutable version and scale, no role leakage',async()=>{
 globalThis.fetch=async(url,init)=>{
  const psych=String(url).includes('/psychologist/')
  const u=new URL(String(url),'https://example.test')
  assert.equal(u.pathname.endsWith((psych?cardId:membershipId)+'/results/trend'),true)
  assert.equal(u.searchParams.get('versionId'),selection.versionId);assert.equal(u.searchParams.get('scaleId'),selection.scaleId);assert.equal(u.searchParams.get('limit'),'200')
  assert.equal(new Headers(init?.headers).get(psych?'X-Expected-Psychologist-Id':'X-Expected-Client-Id'),actorId)
  assert.equal(init?.cache,'no-store')
  return new Response(JSON.stringify(data))
 }
 await readResultTrend({role:'PSYCHOLOGIST',actorId,cardId},selection)
 await readResultTrend({role:'CLIENT',actorId,membershipId},selection)
 globalThis.fetch=async()=>new Response(JSON.stringify({...data,scale:{...data.scale,scaleId:id()}}))
 await assert.rejects(readResultTrend({role:'CLIENT',actorId,membershipId},selection),ProtocolError)
})
test('history trend verifies actor after response, discards switched session',async()=>{
 globalThis.fetch=async(url)=>String(url).includes('/results/trend')?new Response(JSON.stringify(data)):new Response(JSON.stringify({user:{id:id(),displayName:'Synthetic other',email:'other@example.test',role:'PSYCHOLOGIST'}}))
 await assert.rejects(loadVerifiedTrend({role:'PSYCHOLOGIST',actorId,cardId},selection,new AbortController().signal),e=>e instanceof ApiError&&e.code==='SESSION_CHANGED')
})
test('same serialized millisecond preserves server order even if UUID order differs',()=>{
 const first={...a,recordId:'ffffffff-ffff-4fff-bfff-ffffffffffff',attemptId:'ffffffff-ffff-4fff-bfff-ffffffffffff'},second={...a,recordId:'00000000-0000-4000-8000-000000000001',attemptId:'00000000-0000-4000-8000-000000000001'}
 const parsed=trendSchema.parse({...data,items:[first,second],total:2})
 assert.deepEqual(parsed.items.map(p=>p.attemptId),[first.attemptId,second.attemptId])
})