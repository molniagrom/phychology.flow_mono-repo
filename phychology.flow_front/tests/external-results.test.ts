import assert from 'node:assert/strict'
import {test,afterEach} from 'node:test'
import {randomUUID} from 'node:crypto'
import {methodInputSchema,externalResultSchema,getExternalMethods,getExternalMethodVersion,createExternalMethod,publishExternalMethodVersion,getExternalResult,saveExternalResult,type ExternalMethod,type ExternalCreate} from '../src/entities/external-method/index.ts'
import {assignmentInputSchema,psychSchema} from '../src/entities/assignment/model/schemas.ts'
import {clientHistorySchema,trendSchema,readResultTrend} from '../src/entities/result-history/index.ts'
import {ProtocolError} from '../src/shared/api/http.ts'
const id=()=>randomUUID(),actorId=id(),membershipId=id(),cardId=id(),assignmentId=id()
const method:ExternalMethod={methodId:id(),versionId:id(),versionNumber:1,title:'Synthetic external',fields:[{id:id(),label:'Synthetic field',min:'-2.00',max:'10.00'}]}
const {methodId,versionId,versionNumber,title}=method
const methodMeta={methodId,versionId,versionNumber,title}
const input:ExternalCreate={clientRequestId:id(),date:'2026-12-20',values:[{fieldId:method.fields[0].id,value:'0.00'}]}
const record={recordId:id(),revision:1,date:input.date,enteredAt:'2026-12-30T01:00:00Z',authorRole:'CLIENT',method:methodMeta,values:[{fieldId:method.fields[0].id,label:method.fields[0].label,value:'0.00'}],protocol:{versionId:id(),title:'P'},stage:{id:id(),title:'S'}}
const original=globalThis.fetch
afterEach(()=>{globalThis.fetch=original})
test('external method fields exact unique labels and paired configured assignment metadata',()=>{
 const fields=method.fields.map(({label,min,max})=>({label,min,max}))
 assert.equal(methodInputSchema.safeParse({title,fields}).success,true)
 assert.equal(methodInputSchema.safeParse({title,fields:[{...fields[0],min:'bad'}]}).success,false)
 assert.equal(methodInputSchema.safeParse({title,fields:[...fields,{...fields[0],label:fields[0].label.toLowerCase()}]}).success,false)
 const source={kind:'EXTERNAL',title,url:'https://example.org/test',sourceNote:'',methodVersionId:versionId}
 const schedule={mode:'single',total:1,firstDate:'2026-12-20',timeZone:'UTC',earlyOpeningDays:0}
 assert.equal(assignmentInputSchema.safeParse({clientRequestId:id(),source,schedule}).success,true)
 const base={id:assignmentId,cardId,protocolVersionId:id(),stageId:id(),createdAt:'2026-12-30T01:00:00Z',schedule:{...schedule,opensOn:'2026-12-20',availability:'AVAILABLE'}}
 assert.equal(psychSchema.safeParse({...base,source:{...source,externalCompleted:false}}).success,true)
 assert.equal(psychSchema.safeParse({...base,source}).success,false)
 assert.equal(externalResultSchema.safeParse({method,record,canEdit:true}).success,true)
 assert.equal(externalResultSchema.safeParse({method,record:{...record,values:[{...record.values[0],value:'11.00'}]},canEdit:true}).success,false)
})
test('method APIs keep exact immutable version response and metadata',async()=>{
 const clientRequestId=id(),fields=method.fields.map(({label,min,max})=>({label,min,max})),v2={...method,versionId:id(),versionNumber:2}
 globalThis.fetch=async(url,init)=>{
  assert.equal(new Headers(init?.headers).get('X-Expected-Psychologist-Id'),actorId)
  if(String(url).includes('?'))return new Response(JSON.stringify({items:[method],page:1,limit:20,total:1}))
  const body=JSON.parse(String(init?.body))
  if(String(url).endsWith('/versions')){assert.equal(body.expectedVersionId,versionId);return new Response(JSON.stringify({method:v2}))}
  assert.deepEqual(body,{clientRequestId,title,fields});return new Response(JSON.stringify({method}))
 }
 await getExternalMethods(actorId,1);await createExternalMethod(actorId,{title,fields},clientRequestId);await createExternalMethod(actorId,{title,fields},clientRequestId);assert.equal((await publishExternalMethodVersion(actorId,methodId,versionId,{title,fields})).versionNumber,2)
})
test('external result actor scope and idempotent replay allows newest corrected receipt',async()=>{
 const clientScope={role:'CLIENT' as const,actorId,membershipId,assignmentId,methodVersionId:versionId},ownerScope={role:'PSYCHOLOGIST' as const,actorId,cardId,assignmentId,methodVersionId:versionId}
 const latest={...record,revision:3,values:[{...record.values[0],value:'2.00'}]}
 let reads=0
 globalThis.fetch=async(url,init)=>{
  const psych=String(url).includes('/psychologist/')
  assert.match(String(url),new RegExp((psych?cardId:membershipId)+'/assignments/'+assignmentId+'/external-result$'))
  assert.equal(new Headers(init?.headers).get(psych?'X-Expected-Psychologist-Id':'X-Expected-Client-Id'),actorId)
  if(init?.method==='POST'||init?.method==='PATCH')return new Response(JSON.stringify({record:latest}))
  reads++;return new Response(JSON.stringify({method,record,canEdit:true}))
 }
 await getExternalResult(clientScope);await getExternalResult(ownerScope);assert.equal(reads,2)
 assert.equal((await saveExternalResult(clientScope,input)).revision,3)
 assert.equal((await saveExternalResult(ownerScope,{clientRequestId:id(),expectedRevision:1,values:input.values})).revision,3)
 globalThis.fetch=async()=>new Response(JSON.stringify({method:{...method,versionId:id()},record:null,canEdit:false}))
 await assert.rejects(getExternalResult(clientScope),ProtocolError)
})
test('external T0 and trend use separate source, manual labels, no fake attempt or built-in mixing',async()=>{
 const test={versionId,templateId:methodId,versionNumber,title},scale={scaleId:method.fields[0].id,label:method.fields[0].label,aggregation:'MANUAL'},point={source:'EXTERNAL_ASSIGNMENT',recordId:record.recordId,date:record.date,enteredAt:record.enteredAt,status:'COMPLETE',value:'0.00'}
 const row={source:'EXTERNAL_ASSIGNMENT',recordId:record.recordId,assignmentId,occurrenceId:id(),slotNo:1,mode:'single',date:record.date,enteredAt:record.enteredAt,authorRole:record.authorRole,revision:1,protocol:record.protocol,stage:record.stage,test,result:{status:'SCORED',scales:[{...scale,status:'COMPLETE',value:'0.00'}]}}
 assert.equal(clientHistorySchema.safeParse({items:[row],page:1,limit:20,total:1}).success,true)
 assert.equal(clientHistorySchema.safeParse({items:[{...row,attemptId:id()}],page:1,limit:20,total:1}).success,false)
 const trend={test,scale,items:[point],total:1,limit:200,truncated:false}
 assert.equal(trendSchema.safeParse(trend).success,true)
 assert.equal(trendSchema.safeParse({...trend,scale:{scaleId:scale.scaleId,aggregation:'SUM'}}).success,false)
 globalThis.fetch=async(url)=>{assert.match(String(url),/methodKind=EXTERNAL/);return new Response(JSON.stringify(trend))}
 await readResultTrend({role:'CLIENT',actorId,membershipId},{versionId,scaleId:scale.scaleId,scaleNumber:1,title,versionNumber,aggregation:'MANUAL',label:scale.label})
})
test('selected external method revalidation retrieves exact old version, rejects substitution',async()=>{
 globalThis.fetch=async(url,init)=>{
  assert.match(String(url),new RegExp('/external-methods/versions/'+versionId+'$'))
  assert.equal(new Headers(init?.headers).get('X-Expected-Psychologist-Id'),actorId)
  return new Response(JSON.stringify({method}))
 }
 assert.equal((await getExternalMethodVersion(actorId,versionId)).versionId,versionId)
 globalThis.fetch=async()=>new Response(JSON.stringify({method:{...method,versionId:id()}}))
 await assert.rejects(getExternalMethodVersion(actorId,versionId),ProtocolError)
})