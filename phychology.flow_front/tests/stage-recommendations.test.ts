import assert from 'node:assert/strict'
import {test,afterEach} from 'node:test'
import {randomUUID} from 'node:crypto'
import {recommendationSettingsSchema,transitionPreviewInputSchema,transitionConfirmInputSchema,transitionConfirmReceiptSchema} from '../src/entities/stage-transition/model/recommendationSchemas.ts'
import {getRecommendations,saveRecommendations,previewTransition,confirmTransition} from '../src/entities/stage-transition/api/recommendationApi.ts'
import {createDraftRow,rowInput} from '../src/features/manage-stage-transition/model/recommendationDraft.ts'
import {psychSchema,clientDetailSchema} from '../src/entities/assignment/model/schemas.ts'
import {occurrenceListSchema} from '../src/entities/occurrence/model/schemas.ts'
import {dashboardAssignmentSchema} from '../src/entities/psychologist-home/model/schemas.ts'
import {ProtocolError} from '../src/shared/api/http.ts'
const id=()=>randomUUID(),actor=id(),card=id(),protocol=id(),stage=id(),target=id(),version=id(),methodVersion=id(),logical=id(),at='2026-12-30T12:00:00.000Z'
const source={kind:'BUILT_IN' as const,versionId:version,title:'Synthetic',versionNumber:1,templateKind:'UNSCORED' as const}
const external={kind:'EXTERNAL' as const,methodVersionId:methodVersion,title:'External',url:'https://example.org/test',sourceNote:'',versionNumber:1}
const row={...createDraftRow(source),firstDate:'2027-01-03',timeZone:'UTC',earlyOpeningDays:'0',total:'2',mode:'afterCompletion',intervalDays:'7',resultVisibility:'FULL'}
const input=rowInput(row)!
const externalRow={...createDraftRow(external),firstDate:'2027-01-03',timeZone:'UTC',earlyOpeningDays:'0'}
const other=rowInput(externalRow)!
const plan={expectedStageRevision:1,targetStageId:target,expectedRecommendationsRevision:1,items:[input,other]}
const hash='a'.repeat(64),preview={previewHash:hash,items:[{clientRequestId:input.clientRequestId,logicalId:logical,conflicts:[]},{clientRequestId:other.clientRequestId,logicalId:logical,conflicts:[]}]}
const confirm={...plan,clientRequestId:id(),previewHash:hash,resolutions:[{itemRequestId:input.clientRequestId,action:'CREATE' as const,assignmentIds:[]},{itemRequestId:other.clientRequestId,action:'CREATE' as const,assignmentIds:[]}]}
const receipt={transition:{id:id(),protocolVersionId:protocol,fromStageId:stage,toStageId:target,fromRevision:1,toRevision:2,changedAt:at},createdAssignmentIds:[id(),id()],continuedAssignmentIds:[],finishedAssignmentIds:[]}
const previous=globalThis.fetch
afterEach(()=>{globalThis.fetch=previous})
test('explicit recommendation source and schedule, no automatic default or methodless external',()=>{
 assert.equal(rowInput(createDraftRow(source)),null)
 assert.equal(rowInput({...row,resultVisibility:'SCORES_ONLY'}),null)
 assert.ok(input&&other)
 assert.equal(transitionPreviewInputSchema.safeParse({...plan,items:[{...other,source:{kind:'EXTERNAL',title:'X',url:'https://example.org/test',sourceNote:''}}]}).success,false)
 assert.equal(transitionConfirmInputSchema.safeParse({...confirm,resolutions:[...confirm.resolutions,{itemRequestId:id(),action:'CONTINUE',assignmentIds:[id()]}]}).success,false)
 assert.ok(recommendationSettingsSchema.safeParse({revision:0,items:[]}).success)
 assert.equal(recommendationSettingsSchema.safeParse({revision:1,items:[{...source,scoringPlan:{}}]}).success,false)
})
test('owner config exact CAS and preview/confirm same immutable body, separate logical namespaces',async()=>{
 let posts=0
 globalThis.fetch=async(url,init)=>{
  const path=String(url)
  assert.equal(new Headers(init?.headers).get('X-Expected-Psychologist-Id'),actor)
  assert.equal(init?.cache,'no-store');assert.equal(init?.redirect,'error');assert.equal(init?.referrerPolicy,'no-referrer')
  if(path.endsWith('/recommendations')){
   assert.match(path,new RegExp(protocol+'/stages/'+target+'/recommendations$'))
   if(init?.method==='PUT'){assert.deepEqual(JSON.parse(String(init.body)),{expectedRevision:0,items:[{kind:'BUILT_IN',versionId:version}]});return new Response(JSON.stringify({revision:1,items:[source]}))}
   return new Response(JSON.stringify({revision:0,items:[]}))
  }
  assert.match(path,new RegExp(card+'/stage-transition/'))
  if(path.endsWith('/preview')){assert.deepEqual(JSON.parse(String(init?.body)),plan);return new Response(JSON.stringify(preview))}
  posts++;assert.deepEqual(JSON.parse(String(init?.body)),confirm);return new Response(JSON.stringify(receipt),{status:posts===1?201:200})
 }
 assert.deepEqual(await getRecommendations(actor,protocol,target),{revision:0,items:[]})
 assert.deepEqual(await saveRecommendations(actor,protocol,target,0,[{kind:'BUILT_IN',versionId:version}]),{revision:1,items:[source]})
 assert.deepEqual(await previewTransition(actor,card,plan),preview)
 assert.deepEqual(await confirmTransition(actor,card,confirm,{protocolVersionId:protocol,fromStageId:stage}),receipt)
 assert.deepEqual(await confirmTransition(actor,card,confirm,{protocolVersionId:protocol,fromStageId:stage}),receipt)
 assert.equal(posts,2)
 globalThis.fetch=async()=>new Response(JSON.stringify({...receipt,createdAssignmentIds:[id()]}),{status:201})
 await assert.rejects(confirmTransition(actor,card,confirm,{protocolVersionId:protocol,fromStageId:stage}),ProtocolError)
 assert.equal(transitionConfirmReceiptSchema.safeParse({...receipt,finishedAssignmentIds:[receipt.createdAssignmentIds[0]]}).success,false)
})
test('finished schedule and occurrence never masquerade as completed, no future actions',()=>{
 const schedule={mode:'afterCompletion',firstDate:'2027-01-03',timeZone:'UTC',earlyOpeningDays:0,total:2,intervalDays:7,opensOn:'2027-01-03',availability:'FINISHED',finishedAt:at,completed:1,cancelled:0,nextOccurrenceId:null,nextPlannedDate:null,nextOpensOn:null}
 const assignment={id:id(),cardId:card,protocolVersionId:protocol,stageId:stage,createdAt:at,schedule,source:{kind:'BUILT_IN',versionId:version,title:'Synthetic',versionNumber:1,resultVisibility:'FULL'}}
 assert.ok(psychSchema.safeParse(assignment).success)
 assert.equal(psychSchema.safeParse({...assignment,schedule:{...schedule,finishedAt:undefined}}).success,false)
 assert.equal(psychSchema.safeParse({...assignment,schedule:{...schedule,completed:2}}).success,false)
 const summary={assignmentId:assignment.id,cardId:card,pseudonym:'Synthetic',title:'Synthetic',kind:'BUILT_IN',mode:'afterCompletion',availability:'FINISHED',finishedAt:at,completed:1,total:2,nextPlannedDate:null,linkOnly:false}
 assert.ok(dashboardAssignmentSchema.safeParse(summary).success)
 assert.equal(dashboardAssignmentSchema.safeParse({...summary,availability:'COMPLETED'}).success,false)
 const base={plannedDate:'2027-01-03',opensOn:'2027-01-03',nominalPlannedDate:'2027-01-03',nominalOpensOn:'2027-01-03'}
 const done={...base,id:id(),slotNo:1,status:'SUBMITTED',submittedAt:at,completedOn:'2026-12-30'}
 const finished={...base,id:id(),slotNo:2,status:'FINISHED',submittedAt:null,completedOn:null}
 assert.ok(occurrenceListSchema.safeParse({items:[done,finished],completed:1,cancelled:0,total:2,nextOccurrenceId:null,finishedAt:at}).success)
 assert.equal(occurrenceListSchema.safeParse({items:[done,finished],completed:2,cancelled:0,total:2,nextOccurrenceId:null,finishedAt:at}).success,false)
 const single={id:id(),createdAt:at,schedule:{mode:'single',total:1,firstDate:'2027-01-03',opensOn:'2027-01-03',timeZone:'UTC',earlyOpeningDays:0,availability:'FINISHED',finishedAt:at},source:{kind:'BUILT_IN',versionId:version,title:'Synthetic',versionNumber:1},content:{kind:'BUILT_IN',title:'Synthetic',instructions:'',questions:[{id:id(),type:'TEXT',prompt:'Q',required:true}]}}
 assert.equal(clientDetailSchema.safeParse(single).success,false)
})
