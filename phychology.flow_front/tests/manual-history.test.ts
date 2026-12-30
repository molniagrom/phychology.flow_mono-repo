import assert from 'node:assert/strict'
import {test,afterEach} from 'node:test'
import {randomUUID} from 'node:crypto'
import {manualScores,canonicalManualDecimal} from '../src/features/manual-results/model/manualDraft.ts'
import {createHistoricalResult,getHistoricalFields,getHistoricalVersions,releaseHistoricalResult,type HistoryFields,type HistoricalInput} from '../src/entities/manual-results/index.ts'
import {clientHistorySchema,ownerHistorySchema,trendSchema} from '../src/entities/result-history/index.ts'
const id=()=>randomUUID(),actorId=id(),cardId=id(),scope={actorId,cardId}
const testVersionId=id(),scaleId=id(),scale2=id(),protocolVersionId=id(),stageId=id()
const fields:HistoryFields={test:{versionId:testVersionId,templateId:id(),versionNumber:2,title:'Synthetic'},scales:[{scaleId,aggregation:'SUM',min:'-1.00',max:'2.00'},{scaleId:scale2,aggregation:'PERCENT',min:'0.00',max:'100.00'}]}
const input:HistoricalInput={clientRequestId:id(),testVersionId,protocolVersionId,stageId,date:'2020-01-02',timeZone:'UTC',visibility:'OWNER_ONLY',scales:[{scaleId,value:'0.00'},{scaleId:scale2,value:null}]}
const record={source:'MANUAL_HISTORY',entrySource:'MANUAL',recordId:id(),date:input.date,enteredAt:'2026-12-30T01:00:00Z',protocol:{versionId:protocolVersionId,title:'P'},stage:{id:stageId,title:'S'},test:fields.test,result:{status:'SCORED',visibility:'OWNER_ONLY',released:false,scales:[{scaleId,aggregation:'SUM',status:'COMPLETE',value:'0.00'},{scaleId:scale2,aggregation:'PERCENT',status:'INCOMPLETE',value:null}]}}
const original=globalThis.fetch
afterEach(()=>{globalThis.fetch=original})
test('manual entries require explicit omission, zero and negative survive, range checked without rounding',()=>{
 assert.equal(canonicalManualDecimal('-0,25'),'-0.25');assert.equal(canonicalManualDecimal('-0.00'),'0.00');assert.equal(canonicalManualDecimal('1.234'),null)
 assert.equal(manualScores(fields,{}),null)
 assert.equal(manualScores(fields,{[scaleId]:{raw:'',missing:false},[scale2]:{raw:'',missing:true}}),null)
 assert.equal(manualScores(fields,{[scaleId]:{raw:'-1.01',missing:false},[scale2]:{raw:'',missing:true}}),null)
 assert.deepEqual(manualScores(fields,{[scaleId]:{raw:'0',missing:false},[scale2]:{raw:'',missing:true}}),input.scales)
})
test('owner manual APIs use exact card actor, frozen request, independent release',async()=>{
 let calls=0
 globalThis.fetch=async(url,init)=>{
  assert.equal(new Headers(init?.headers).get('X-Expected-Psychologist-Id'),actorId);assert.match(String(url),new RegExp(cardId+'/results/history'))
  if(String(url).includes('/fields?'))return new Response(JSON.stringify(fields))
  if(String(url).endsWith('/release'))return new Response(JSON.stringify({released:true}))
  assert.deepEqual(JSON.parse(String(init?.body)),input);calls++;return new Response(JSON.stringify({record}),{status:calls===1?201:200})
 }
 await getHistoricalFields(scope,testVersionId);await createHistoricalResult(scope,input);await createHistoricalResult(scope,input);assert.equal(calls,2)
 await releaseHistoricalResult(scope,record.recordId)
})
test('manual history and trend never fake attempt identity, client excludes owner visibility',()=>{
 const page={items:[record],page:1,limit:20,total:1}
 assert.equal(ownerHistorySchema.safeParse(page).success,true)
 assert.equal(ownerHistorySchema.safeParse({...page,items:[{...record,entrySource:'EXCEL_IMPORT'}]}).success,true)
 assert.equal(ownerHistorySchema.safeParse({...page,items:[{...record,entrySource:undefined}]}).success,false)
 assert.equal(clientHistorySchema.safeParse(page).success,false)
 const {visibility,released,...result}=record.result;void visibility;void released
 assert.equal(clientHistorySchema.safeParse({...page,items:[{...record,result}]}).success,true)
 assert.equal(ownerHistorySchema.safeParse({...page,items:[{...record,attemptId:id()}]}).success,false)
 const trend={test:fields.test,scale:{scaleId,aggregation:'SUM'},items:[{source:'MANUAL_HISTORY',recordId:record.recordId,date:record.date,enteredAt:record.enteredAt,status:'COMPLETE',value:'0.00'}],total:1,limit:200,truncated:false}
 assert.equal(trendSchema.safeParse(trend).success,true)
 assert.equal(trendSchema.safeParse({...trend,items:[{...trend.items[0],submittedAt:record.enteredAt}]}).success,false)
})
test('independent built-in and manual UUID namespaces do not collide in history or trend',()=>{
 const {visibility,released,...result}=record.result;void visibility;void released
 const manual={...record,result}
 const builtIn={source:'BUILT_IN',recordId:record.recordId,attemptId:record.recordId,assignmentId:id(),occurrenceId:id(),slotNo:1,mode:'single',date:record.date,submittedAt:record.enteredAt,protocol:record.protocol,stage:record.stage,test:record.test,result}
 assert.equal(clientHistorySchema.safeParse({items:[manual,builtIn],page:1,limit:20,total:2}).success,true)
 const point={recordId:record.recordId,date:record.date,status:'COMPLETE',value:'0.00'}
 assert.equal(trendSchema.safeParse({test:fields.test,scale:{scaleId,aggregation:'SUM'},items:[{...point,source:'BUILT_IN',attemptId:record.recordId,submittedAt:record.enteredAt},{...point,source:'MANUAL_HISTORY',enteredAt:record.enteredAt}],total:2,limit:200,truncated:false}).success,true)
})
test('historical catalogue keeps earlier and current immutable versions with same title distinct',async()=>{
 const templateId=id(),v1={versionId:id(),templateId,versionNumber:1,title:'Same synthetic title'},v2={versionId:id(),templateId,versionNumber:2,title:v1.title}
 globalThis.fetch=async(url,init)=>{
  const path=String(url)
  assert.match(path,new RegExp(cardId+'/results/history/(test-versions|protocol-versions)\\?page=1&limit=20$'))
  assert.equal(new Headers(init?.headers).get('X-Expected-Psychologist-Id'),actorId)
  return new Response(JSON.stringify({items:[v2,v1],page:1,limit:20,total:2}))
 }
 for(const kind of ['test','protocol'] as const){
  const result=await getHistoricalVersions(scope,kind,1)
  assert.deepEqual(result.items,[v2,v1])
 }
})