import assert from 'node:assert/strict'
import {test,afterEach} from 'node:test'
import {randomUUID} from 'node:crypto'
import {externalHistoricalPayload} from '../src/features/manual-results/model/manualDraft.ts'
import {externalHistoricalCatalogSchema,getExternalHistoricalVersions,createExternalHistoricalResult,releaseHistoricalResult} from '../src/entities/manual-results/index.ts'
import {clientHistorySchema,ownerHistorySchema,trendSchema,readResultTrend} from '../src/entities/result-history/index.ts'
import {ProtocolError} from '../src/shared/api/http.ts'
const id=()=>randomUUID(),actorId=id(),cardId=id(),membershipId=id(),methodId=id()
const method={methodId,versionId:id(),versionNumber:1,title:'Same title',fields:[{id:id(),label:'A',min:'-2.00',max:'10.00'},{id:id(),label:'B',min:'0.00',max:'5.00'}]}
const newer={...method,versionId:id(),versionNumber:2,fields:[{...method.fields[0],id:id()}]}
const base={clientRequestId:id(),methodVersionId:method.versionId,protocolVersionId:id(),stageId:id(),date:'2020-01-01',timeZone:'Europe/Chisinau',visibility:'OWNER_ONLY' as const}
const entries={[method.fields[0].id]:{raw:'0',missing:false},[method.fields[1].id]:{raw:'',missing:true}}
const payload=externalHistoricalPayload(base,method,entries)!
const result={status:'SCORED',scales:method.fields.map((f,i)=>({scaleId:f.id,label:f.label,aggregation:'MANUAL',status:i===0?'COMPLETE':'INCOMPLETE',value:i===0?'0.00':null}))}
const row={source:'EXTERNAL_HISTORY',entrySource:'MANUAL',recordId:id(),date:base.date,enteredAt:'2026-12-30T01:00:00Z',authorRole:'PSYCHOLOGIST',protocol:{versionId:base.protocolVersionId,title:'Prior protocol'},stage:{id:base.stageId,title:'Prior stage'},test:{templateId:methodId,versionId:method.versionId,title:method.title,versionNumber:1},result}
const owner={...row,result:{...result,visibility:'OWNER_ONLY',released:false}}
const page=(items:unknown[])=>({items,page:1,limit:20,total:items.length})
const oldFetch=globalThis.fetch
afterEach(()=>{globalThis.fetch=oldFetch})
test('historical external archive retains exact versions and zero/null without value carryover',()=>{
 assert.equal(externalHistoricalCatalogSchema.safeParse(page([newer,method])).success,true)
 assert.equal(externalHistoricalCatalogSchema.safeParse(page([method,method])).success,false)
 assert.deepEqual(payload.values,[{fieldId:method.fields[0].id,value:'0.00'},{fieldId:method.fields[1].id,value:null}])
 assert.equal(externalHistoricalPayload(base,newer,entries),null)
 assert.equal(externalHistoricalPayload(base,method,{...entries,[method.fields[0].id]:{raw:'-2,01',missing:false}}),null)
 assert.equal(externalHistoricalPayload(base,method,{...entries,[method.fields[0].id]:{raw:'',missing:false}}),null)
})
test('history role-specific external projection rejects owner metadata and fake assignment fields',()=>{
 assert.equal(ownerHistorySchema.safeParse(page([owner])).success,true)
 assert.equal(clientHistorySchema.safeParse(page([row])).success,true)
 assert.equal(clientHistorySchema.safeParse(page([{...row,entrySource:'EXCEL_IMPORT'}])).success,true)
 assert.equal(clientHistorySchema.safeParse(page([{...row,entrySource:undefined}])).success,false)
 assert.equal(clientHistorySchema.safeParse(page([owner])).success,false)
 assert.equal(ownerHistorySchema.safeParse(page([row])).success,false)
 assert.equal(clientHistorySchema.safeParse(page([{...row,assignmentId:id()}])).success,false)
 assert.equal(clientHistorySchema.safeParse(page([{...row,authorRole:'CLIENT'}])).success,false)
})
test('scoped external history API immutable version, replay, release and receipt identity',async()=>{
 let count=0
 globalThis.fetch=async(url,init)=>{
  assert.equal(new Headers(init?.headers).get('X-Expected-Psychologist-Id'),actorId)
  assert.match(String(url),new RegExp('/client-cards/'+cardId+'/results/external-history'))
  if(String(url).includes('method-versions?'))return new Response(JSON.stringify(page([newer,method])))
  if(String(url).endsWith('/release')){assert.match(String(url),new RegExp('/'+row.recordId+'/release$'));return new Response(JSON.stringify({released:true}))}
  assert.deepEqual(JSON.parse(String(init?.body)),payload);count++;return new Response(JSON.stringify({record:owner}))
 }
 const scope={actorId,cardId}
 assert.equal((await getExternalHistoricalVersions(scope,1)).items[1].versionId,method.versionId)
 await createExternalHistoricalResult(scope,payload);await createExternalHistoricalResult(scope,payload);assert.equal(count,2)
 await releaseHistoricalResult(scope,row.recordId,undefined,'EXTERNAL_HISTORY')
 globalThis.fetch=async()=>new Response(JSON.stringify({record:{...owner,test:{...owner.test,versionId:newer.versionId}}}))
 await assert.rejects(createExternalHistoricalResult(scope,payload),ProtocolError)
})
test('external trend combines assigned and historical points only for external aggregation',async()=>{
 const scale={scaleId:method.fields[0].id,label:method.fields[0].label,aggregation:'MANUAL'}
 const first={source:'EXTERNAL_HISTORY',recordId:row.recordId,date:row.date,enteredAt:row.enteredAt,status:'COMPLETE',value:'0.00'}
 const next={...first,source:'EXTERNAL_ASSIGNMENT',date:'2021-01-01'}
 const trend={test:row.test,scale,items:[first,next],total:2,limit:200,truncated:false}
 assert.equal(trendSchema.safeParse(trend).success,true)
 assert.equal(trendSchema.safeParse({...trend,scale:{scaleId:scale.scaleId,aggregation:'SUM'}}).success,false)
 assert.equal(trendSchema.safeParse({...trend,items:[first,first]}).success,false)
 globalThis.fetch=async(url)=>{assert.match(String(url),/methodKind=EXTERNAL/);return new Response(JSON.stringify(trend))}
 const result=await readResultTrend({role:'CLIENT',actorId,membershipId},{versionId:method.versionId,scaleId:scale.scaleId,title:method.title,versionNumber:1,scaleNumber:1,aggregation:'MANUAL',label:scale.label})
 assert.equal(result.items.length,2)
})