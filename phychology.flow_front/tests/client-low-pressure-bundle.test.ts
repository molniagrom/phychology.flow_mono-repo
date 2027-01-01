import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {clientScheduleSchema,clientDetailSchema} from '../src/entities/assignment/model/schemas.ts'
import {clientOccurrenceListSchema} from '../src/entities/occurrence/model/schemas.ts'
import {assignmentBundleInputSchema,createAssignmentBundle} from '../src/entities/assignment/api/assignmentBundleApi.ts'
const id=randomUUID(),v=randomUUID(),at='2027-01-01T00:00:00.000Z'
const closed={mode:'single',availability:'CLOSED',nextOccurrenceId:null,nextPlannedDate:null,nextOpensOn:null,submittedAt:null}
test('client neutral closed only reopens actual submitted single; rejects internal metadata',()=>{
 const base={id,createdAt:at,source:{kind:'BUILT_IN',versionId:v,versionNumber:1,title:'Synthetic'},content:{kind:'BUILT_IN',title:'Synthetic',instructions:'',questions:[{id:randomUUID(),type:'TEXT',prompt:'Q',required:false}]}}
 assert.equal(clientDetailSchema.safeParse({...base,schedule:closed}).success,false)
 assert.equal(clientDetailSchema.safeParse({...base,schedule:{...closed,submittedAt:at}}).success,true)
 assert.equal(clientScheduleSchema.safeParse({...closed,total:7}).success,false)
 assert.equal(clientScheduleSchema.safeParse({...closed,availability:'ENDED_WITH_MISSES'}).success,false)
 const receipt={id,status:'SUBMITTED',plannedDate:null,opensOn:null,submittedAt:at,completedOn:'2027-01-01'}
 assert.equal(clientOccurrenceListSchema.safeParse({items:[receipt],nextOccurrenceId:null}).success,true)
 assert.equal(clientOccurrenceListSchema.safeParse({items:[{...receipt,slotNo:3}],nextOccurrenceId:null}).success,false)
 assert.equal(clientOccurrenceListSchema.safeParse({items:[receipt],nextOccurrenceId:null,total:5}).success,false)
})
test('bundle strictly single, 1–20 distinct item keys and exact atomic receipt replay',async()=>{
 const row={clientRequestId:randomUUID(),schedule:{mode:'single',total:1,firstDate:'2027-01-01',timeZone:'UTC',earlyOpeningDays:0},source:{kind:'BUILT_IN',versionId:v,resultVisibility:'FULL'}}
 const body={clientRequestId:randomUUID(),expectedStageRevision:2,items:[row,{...row,clientRequestId:randomUUID()}]}
 assert.equal(assignmentBundleInputSchema.safeParse(body).success,true)
 assert.equal(assignmentBundleInputSchema.safeParse({...body,items:[row,row]}).success,false)
 assert.equal(assignmentBundleInputSchema.safeParse({...body,items:[]}).success,false)
 const original=globalThis.fetch,calls:unknown[]=[]
 try{
  globalThis.fetch=async(path,init)=>{assert.match(String(path),/assignments\/bundle$/);assert.equal(new Headers(init?.headers).get('X-Expected-Psychologist-Id'),id);calls.push(JSON.parse(String(init?.body)));return Response.json({batchId:v,assignmentIds:[id,v]})}
  const parsed=assignmentBundleInputSchema.parse(body)
  const a=await createAssignmentBundle(id,id,parsed),b=await createAssignmentBundle(id,id,parsed)
  assert.deepEqual(a,b);assert.deepEqual(calls,[parsed,parsed])
 }finally{globalThis.fetch=original}
})
