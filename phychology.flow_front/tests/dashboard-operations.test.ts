import assert from 'node:assert/strict'
import {test,afterEach} from 'node:test'
import {randomUUID} from 'node:crypto'
import {dashboardAssignmentPageSchema,dashboardAnalyticsSchema,dashboardAssignmentLastPage,readDashboardAssignments,readDashboardAnalytics} from '../src/entities/psychologist-home/index.ts'
import {loadVerifiedDashboardAssignments,loadVerifiedDashboardAnalytics} from '../src/features/dashboard-operations/model/operationAccess.ts'
import {ApiError,ProtocolError} from '../src/shared/api/http.ts'
const id=()=>randomUUID(),actorId=id(),cardId=id()
const completed={assignmentId:id(),cardId,pseudonym:'Synthetic',title:'Completed',kind:'BUILT_IN',mode:'single',availability:'COMPLETED',completed:1,total:1,nextPlannedDate:null,linkOnly:false}
const link={assignmentId:id(),cardId,pseudonym:'Synthetic',title:'Link only',kind:'EXTERNAL',mode:'single',availability:'AVAILABLE',completed:null,total:1,nextPlannedDate:'2026-12-20',linkOnly:true}
const paused={assignmentId:id(),cardId,pseudonym:'Synthetic',title:'Paused series',kind:'BUILT_IN',mode:'calendar',availability:'PAUSED',completed:1,total:3,nextPlannedDate:'2027-01-01',linkOnly:false}
const page={items:[completed,link,paused],page:2,limit:20,total:23}
const emptyPage={items:[],page:1,limit:20,total:0}
const analytics={metrics:{linkedClients:1,assignments:3,completedPassages:2,activeInvitations:1},assignmentProgress:{noRecordedCompletion:0,partiallyCompleted:1,fullyCompleted:1,linkOnly:1},passages:{builtIn:2,external:0},history:{manualBuiltIn:4,manualExternal:2,importedBuiltIn:3,importedExternal:1}}
const emptyAnalytics={metrics:{linkedClients:0,assignments:0,completedPassages:0,activeInvitations:0},assignmentProgress:{noRecordedCompletion:0,partiallyCompleted:0,fullyCompleted:0,linkOnly:0},passages:{builtIn:0,external:0},history:{manualBuiltIn:0,manualExternal:0,importedBuiltIn:0,importedExternal:0}}
const previous=globalThis.fetch
afterEach(()=>{globalThis.fetch=previous})
test('assignment page validates exact source/status, zero and untracked link; rejects leaking details and false counts',()=>{
 assert.equal(dashboardAssignmentPageSchema.safeParse(page).success,true)
 assert.equal(dashboardAssignmentPageSchema.safeParse(emptyPage).success,true)
 assert.equal(dashboardAssignmentPageSchema.safeParse({...emptyPage,total:23}).success,false)
 assert.equal(dashboardAssignmentPageSchema.safeParse({...emptyPage,page:2,total:1}).success,true)
 assert.equal(dashboardAssignmentPageSchema.safeParse({...page,items:[link,link]}).success,false)
 assert.equal(dashboardAssignmentPageSchema.safeParse({...page,total:21}).success,false)
 assert.equal(dashboardAssignmentPageSchema.safeParse({...page,items:[{...link,completed:0}]}).success,false)
 assert.equal(dashboardAssignmentPageSchema.safeParse({...page,items:[{...paused,urls:['https://example.invalid']}]}).success,false)
 assert.equal(dashboardAssignmentLastPage(0),1);assert.equal(dashboardAssignmentLastPage(21),2);assert.equal(dashboardAssignmentLastPage(1),1)
})
test('analytics is all-time actual operational counts and excludes malformed/clinical or inconsistent aggregates',()=>{
 assert.equal(dashboardAnalyticsSchema.safeParse(analytics).success,true)
 assert.equal(dashboardAnalyticsSchema.safeParse(emptyAnalytics).success,true)
 assert.equal(dashboardAnalyticsSchema.safeParse({...analytics,assignmentProgress:{...analytics.assignmentProgress,linkOnly:0}}).success,false)
 assert.equal(dashboardAnalyticsSchema.safeParse({...analytics,passages:{builtIn:2,external:1}}).success,false)
 assert.equal(dashboardAnalyticsSchema.safeParse({...analytics,clinicalAverage:75}).success,false)
 assert.equal(dashboardAnalyticsSchema.safeParse({...analytics,history:{...analytics.history,score:0}}).success,false)
})
test('role-scoped dashboard operation APIs enforce expected actor, no-store, exact paging and no write request',async()=>{
 globalThis.fetch=async(url,init)=>{
  assert.equal(new Headers(init?.headers).get('X-Expected-Psychologist-Id'),actorId)
  assert.equal(init?.credentials,'include');assert.equal(init?.cache,'no-store');assert.equal(init?.redirect,'error');assert.equal(init?.referrerPolicy,'no-referrer')
  assert.equal(init?.method,undefined)
  if(String(url).endsWith('/dashboard/assignments?page=2&limit=20'))return new Response(JSON.stringify(page))
  assert.match(String(url),/\/dashboard\/analytics$/);return new Response(JSON.stringify(analytics))
 }
 assert.deepEqual(await readDashboardAssignments(actorId,2),page);assert.deepEqual(await readDashboardAnalytics(actorId),analytics)
 globalThis.fetch=async()=>new Response(JSON.stringify({...page,page:1}))
 await assert.rejects(readDashboardAssignments(actorId,2),ProtocolError)
})
function session(actor:string){return new Response(JSON.stringify({user:{id:actor,displayName:'Synthetic owner',email:'owner@example.invalid',role:'PSYCHOLOGIST'}}))}
test('assignment and analytics reads verify actor before and after; switched or aborted response never returns prior data',async()=>{
 for(const [reader,response] of [[loadVerifiedDashboardAssignments,page],[loadVerifiedDashboardAnalytics,analytics]] as const){
  let switched=false
  globalThis.fetch=async(url)=>String(url).endsWith('/auth/me')?session(switched?id():actorId):(switched=true,new Response(JSON.stringify(response)))
  await assert.rejects(reader(actorId,2,new AbortController().signal),(e:unknown)=>e instanceof ApiError&&e.code==='SESSION_CHANGED')
  const controller=new AbortController()
  globalThis.fetch=async(url)=>String(url).endsWith('/auth/me')?session(actorId):(controller.abort(),new Response(JSON.stringify(response)))
  await assert.rejects(reader(actorId,2,controller.signal))
 }
})