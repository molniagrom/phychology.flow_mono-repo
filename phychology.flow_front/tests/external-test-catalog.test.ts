import test from 'node:test'
import assert from 'node:assert/strict'
import {adminCardSchema,catalogDraftSchema,publicCatalogVersionSchema,savedReferenceSchema,catalogContentSchema} from '../src/entities/external-test-catalog/model/schemas.ts'
import {getAdminCatalog,mutateCatalog,getPsychCatalog,changeSavedTest} from '../src/entities/external-test-catalog/api/catalogApi.ts'
import {assignmentCreateInputSchema,assignmentInputSchema,psychSchema,clientDetailSchema} from '../src/entities/assignment/model/schemas.ts'
import {createAssignment} from '../src/entities/assignment/api/assignmentApi.ts'
import {recommendationSettingsSchema,recommendationSaveSchema} from '../src/entities/stage-transition/model/recommendationSchemas.ts'
const id='00000000-0000-4000-8000-000000000001',versionId='00000000-0000-4000-8000-000000000002',requestId='00000000-0000-4000-8000-000000000003'
const stamp='2027-01-01T00:00:00.000Z',url='https://www.synthetic-catalog.org/test#one'
const content={title:'Synthetic external',url,sourceNote:''}
const version={...content,id,versionId,versionNumber:1,publishedAt:stamp,coverKey:'DEFAULT' as const,availability:'AVAILABLE' as const}
const {url:unusedUrl,...rest}=version
void unusedUrl
const blocked={...rest,availability:'BLOCKED' as const}
const draft={...content,id,revision:1,baseVersionId:null,coverKey:'DEFAULT' as const}
const admin={id,role:'ADMIN' as const},psych={id,role:'PSYCHOLOGIST' as const}
const card={id,status:'DRAFT' as const,revision:1,currentVersionId:null,version:null,hasDraft:true,draftTitle:content.title}
const schedule={mode:'single' as const,firstDate:'2027-01-01',timeZone:'UTC',earlyOpeningDays:0,total:1 as const}
test('catalog blocks raw URL disclosure to psychologist but admin may manage non-clickable exact URL',()=>{
 assert.equal(publicCatalogVersionSchema.safeParse(version).success,true)
 assert.equal(publicCatalogVersionSchema.safeParse(blocked).success,true)
 assert.equal(publicCatalogVersionSchema.safeParse({...blocked,url}).success,false)
 assert.equal(adminCardSchema.safeParse({...card,status:'ACTIVE',currentVersionId:versionId,version:{...blocked,url}}).success,true)
 assert.equal(catalogContentSchema.safeParse({...content,url:'https://127.0.0.1/'}).success,false)
 assert.equal(catalogContentSchema.safeParse({...content,url:'https://www.synthetic-catalog.org/test?secret=abc'}).success,false)
 assert.equal(catalogDraftSchema.safeParse(draft).success,true)
 assert.equal(savedReferenceSchema.safeParse({kind:'EXTERNAL',id,savedAt:stamp,availability:'BLOCKED',item:blocked}).success,true)
 assert.equal(savedReferenceSchema.safeParse({kind:'EXTERNAL',id,savedAt:stamp,availability:'BLOCKED',item:{...blocked,url}}).success,false)
})
test('catalog create exact version only; legacy stage input never accepts catalog source; blocked assignment excludes URL',()=>{
 const input={clientRequestId:requestId,schedule,source:{kind:'EXTERNAL' as const,catalogVersionId:versionId}}
 assert.equal(assignmentCreateInputSchema.safeParse(input).success,true)
 assert.equal(assignmentCreateInputSchema.safeParse({...input,source:{...input.source,url}}).success,false)
 assert.equal(assignmentInputSchema.safeParse(input).success,false)
 const source={kind:'EXTERNAL',catalogVersionId:versionId,title:content.title,sourceNote:'',linkStatus:'BLOCKED'}
 const full={id,cardId:id,protocolVersionId:id,stageId:id,createdAt:stamp,schedule:{...schedule,opensOn:schedule.firstDate,availability:'AVAILABLE'},source}
 assert.equal(psychSchema.safeParse(full).success,true)
 assert.equal(psychSchema.safeParse({...full,source:{...source,url}}).success,false)
 const detail={id,createdAt:stamp,schedule:{mode:'single',availability:'AVAILABLE',nextOccurrenceId:null,nextPlannedDate:schedule.firstDate,nextOpensOn:schedule.firstDate,submittedAt:null},source:{kind:'EXTERNAL',title:content.title},content:{kind:'EXTERNAL',title:content.title,linkStatus:'BLOCKED'}}
 assert.equal(clientDetailSchema.safeParse(detail).success,true)
 assert.equal(clientDetailSchema.safeParse({...detail,content:{...detail.content,url}}).success,false)
 const configured={kind:'EXTERNAL',methodVersionId:id,title:content.title,sourceNote:'',versionNumber:1,linkStatus:'BLOCKED'}
 assert.equal(recommendationSettingsSchema.safeParse({revision:1,items:[configured]}).success,true)
 assert.equal(recommendationSaveSchema.safeParse({expectedRevision:1,items:[configured]}).success,false)
})
test('catalog and assignment exact REST identity, draft generation and frozen replay',async()=>{
 const original=globalThis.fetch
 const calls:{path:string;init?:RequestInit}[]=[]
 const response={id,cardId:id,protocolVersionId:id,stageId:id,createdAt:stamp,schedule:{...schedule,opensOn:schedule.firstDate,availability:'AVAILABLE'},source:{kind:'EXTERNAL',catalogVersionId:versionId,title:content.title,sourceNote:'',linkStatus:'BLOCKED'}}
 const responses=[{items:[card],page:1,limit:20,total:1},{draft:{...draft,revision:2}},{draft:{...draft,revision:2}},{items:[blocked],page:1,limit:20,total:1},{saved:true},{saved:false},{assignment:response}]
 globalThis.fetch=async(input,init)=>{calls.push({path:String(input),init});return Response.json(responses.shift())}
 try{
  await getAdminCatalog(admin,1,'DRAFT','synthetic')
  const op={kind:'PATCH' as const,id,input:{...content,expectedRevision:1,expectedBaseVersionId:null,clientRequestId:requestId}}
  await mutateCatalog(admin,op);await mutateCatalog(admin,op)
  await getPsychCatalog(psych,1)
  await changeSavedTest(psych,'EXTERNAL',id,true);await changeSavedTest(psych,'EXTERNAL',id,false)
  await createAssignment(id,id,{clientRequestId:requestId,schedule,source:{kind:'EXTERNAL',catalogVersionId:versionId}})
  assert.equal(calls[1].init?.body,calls[2].init?.body)
  assert.equal(JSON.parse(String(calls[1].init?.body)).expectedBaseVersionId,null)
  assert.equal(new Headers(calls[1].init?.headers).get('X-Expected-Admin-Id'),id)
  assert.equal(new Headers(calls[3].init?.headers).get('X-Expected-Psychologist-Id'),id)
  assert.equal(calls[4].path,'/api/v1/psychologist/saved-tests/EXTERNAL/'+id)
  assert.equal(calls[5].init?.method,'DELETE')
  assert.deepEqual(JSON.parse(String(calls[6].init?.body)).source,{kind:'EXTERNAL',catalogVersionId:versionId})
  assert.equal(calls.every(c=>c.init?.cache==='no-store'&&c.init?.redirect==='error'),true)
 }finally{globalThis.fetch=original}
})

test('catalog rejects syntactically valid stale mutation receipts',async()=>{
 const original=globalThis.fetch
 globalThis.fetch=async()=>Response.json({draft})
 try{
  await assert.rejects(mutateCatalog(admin,{kind:'PATCH',id,input:{...content,clientRequestId:requestId,expectedRevision:1,expectedBaseVersionId:null}}),/Unexpected API response/)
 }finally{globalThis.fetch=original}
})
