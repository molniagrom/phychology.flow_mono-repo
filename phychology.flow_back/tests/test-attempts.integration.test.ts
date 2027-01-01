import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {createServer,type Server} from 'node:http'
import {before,after,test} from 'node:test'
import type {PoolClient} from 'pg'
import {createApp} from '../src/app.js'
import {pool} from '../src/db/pool.js'
import {auditPool,auditService} from '../src/modules/audit/audit.service.js'
import {hashSessionToken,newSessionToken} from '../src/modules/auth/session.js'
import {protocolRepository,type ProtocolActor} from '../src/modules/protocols/protocol.repository.js'
import {testTemplateRepository,type TestTemplateActor} from '../src/modules/test-templates/test-template.repository.js'
import {clientCardRepository} from '../src/modules/client-cards/client-card.repository.js'
import {clientIdentityRepository} from '../src/modules/client-identity/client-identity.repository.js'
import {assignmentService} from '../src/modules/test-assignments/assignment.service.js'
import {attemptService} from '../src/modules/test-attempts/attempt.service.js'
import {externalService} from '../src/modules/external-results/external.service.js'
import type {ExternalTransactionRunner} from '../src/modules/external-results/external.routes.js'
import {dashboardService} from '../src/modules/dashboard/dashboard.service.js'
import {intakeService} from '../src/modules/intake/intake.service.js'
import type {IntakeTransactionRunner} from '../src/modules/intake/intake.routes.js'
import {stageTransitionService} from '../src/modules/client-cards/stage-transition.service.js'
import type {StageTransitionRunner} from '../src/modules/client-cards/stage-transition.routes.js'
import type {DashboardTransactionRunner} from '../src/modules/dashboard/dashboard.routes.js'
import {historyService} from '../src/modules/test-history/history.service.js'
import type {HistoryTransactionRunner} from '../src/modules/test-history/history.routes.js'
import type {AttemptTransactionRunner} from '../src/modules/test-attempts/attempt.routes.js'
import type {Answer} from '../src/modules/test-attempts/attempt.schemas.js'
import {createHash,randomBytes} from 'node:crypto'
import {assignmentCreate,type AssignmentInput} from '../src/modules/test-assignments/assignment.schemas.js'
import type {AssignmentTransactionRunner} from '../src/modules/test-assignments/assignment.routes.js'
import {addCalendarDays} from '../src/modules/therapy-domain/series-schedule.js'

const origin=process.env.APP_ORIGIN??'',root='/api/v1/psychologist/client-cards',clientRoot='/api/v1/client/memberships'
const tables=['client_intakes','psychologist_stage_recommendations','client_stage_transition_confirmations','client_test_assignment_finishes','protocol_templates','protocol_versions','protocol_stages','test_templates','test_template_versions','test_template_drafts','external_test_links','client_cards','client_invitations','client_accounts','client_login_reservations','client_memberships','client_sessions','client_invitation_setups','client_credential_throttles','client_test_assignments','client_test_attempts','client_test_occurrences','client_test_occurrence_decisions','client_test_results','client_test_result_releases','client_historical_results','client_historical_result_releases','external_methods','external_method_versions','client_external_results','client_external_result_corrections','client_external_historical_results','client_external_historical_result_releases','client_history_import_batches','client_history_import_items','client_card_stage_transitions','client_test_attempt_completion_context']
let db:PoolClient,server:Server,url:string,owner:ProtocolActor,other:ProtocolActor,emptyOwner:ProtocolActor,admin:TestTemplateActor,ownerToken:string,otherToken:string,emptyToken:string
let ownVersion:{versionId:string;templateId:string;versionNumber:number;title:string},foreignVersion:typeof ownVersion,globalVersion:typeof ownVersion
let linked:{cardId:string;membershipId:string;clientId:string;cookie:string},second:typeof linked,foreignLinked:typeof linked,unlinked:string
let schedule:AssignmentInput['schedule'],firstBuiltId:string,firstExternalId:string,futureId:string,attemptIdValue:string,completedRevision:number; let qText:string,qChoice:string,qNumber:string
const ids=new Set<string>()
const adminToken=newSessionToken()
function guard(){
  assert.equal(process.env.NODE_ENV,'test');const u=new URL(process.env.DATABASE_URL??'')
  assert.ok(['postgres:','postgresql:'].includes(u.protocol));assert.ok(['localhost','127.0.0.1','[::1]'].includes(u.hostname))
  assert.equal(u.port,'5432');assert.equal(u.username,'flow_test_app');assert.equal(u.pathname,'/phychology_flow_test');assert.equal(u.search,'');assert.equal(u.hash,'')
}
async function verify(c:PoolClient){assert.deepEqual((await c.query('SELECT current_database() db,current_user role')).rows[0],{db:'phychology_flow_test',role:'flow_test_app'})}
async function fixture(id:string,token:string){
  await db.query("INSERT INTO users(id,email_normalized,display_name,password_hash) VALUES($1,$2,'Synthetic assignment owner','not-a-login-hash')",[id,'assignment-'+id+'@example.test'])
  await db.query("INSERT INTO auth_sessions(id,user_id,token_hash,expires_at) VALUES($1,$2,$3,now()+interval '1 hour')",[randomUUID(),id,hashSessionToken(token)])
}
async function publish(actor:TestTemplateActor,title:string){
  const repo=testTemplateRepository(db),draft=await repo.createBlankDraft(actor,actor.role==='ADMIN'?false:undefined)
  const saved=await repo.saveDraft(actor,draft.templateId,{expectedRevision:draft.revision,expectedBaseVersionId:draft.baseVersionId,title,author:'Synthetic',instructions:'Generic exercise',questions:[{id:randomUUID(),type:'TEXT',prompt:'Neutral prompt',required:false}]})
  return repo.publishDraft(actor,saved.templateId,saved.revision,saved.baseVersionId)
}
async function linkedCard(actor:ProtocolActor,protocolVersionId:string,stageId:string,previous?:typeof linked){
  const card=await clientCardRepository(db).create(actor.id,{protocolVersionId,stageId,clientRequestId:randomUUID()})
  const token=new URL(card.credentials.link).hash.slice(1),identity=clientIdentityRepository(db)
  if(previous){
    const result=await identity.acceptExisting(token,card.credentials.code,'Same fictional alias',previous.cookie.split('=')[1],previous.clientId)
    assert.ok(!('failure' in result))
    return {cardId:card.card.id,membershipId:result.memberships.find(m=>m.cardId===card.card.id)!.id,clientId:previous.clientId,cookie:previous.cookie}
  }
  const setup=await identity.prepare(token,card.credentials.code);assert.ok(!('failure' in setup))
  const result=await identity.acceptNew(token,{code:card.credentials.code,setupToken:setup.setupToken,pseudonym:'Same fictional alias',password:'Synthetic assignment passphrase'})
  assert.ok(!('failure' in result))
  return {cardId:card.card.id,membershipId:result.data.memberships[0]!.id,clientId:result.data.client.id,cookie:'pf_client_session='+result.token}
}
const runner:AssignmentTransactionRunner=async work=>{
  await db.query('SAVEPOINT assignment_http')
  try{const result=await work(assignmentService(db));await db.query('RELEASE SAVEPOINT assignment_http');return result}
  catch(e){await db.query('ROLLBACK TO SAVEPOINT assignment_http');await db.query('RELEASE SAVEPOINT assignment_http');throw e}
}
before(async()=>{
  guard();db=await pool.connect();await verify(db);for(const table of tables)assert.equal((await db.query('SELECT count(*)::int n FROM '+table)).rows[0].n,0)
  owner={role:'PSYCHOLOGIST',id:randomUUID()};other={role:'PSYCHOLOGIST',id:randomUUID()};admin={role:'ADMIN',id:randomUUID()};ownerToken=newSessionToken();otherToken=newSessionToken();emptyOwner={role:'PSYCHOLOGIST',id:randomUUID()};emptyToken=newSessionToken()
  await db.query('BEGIN');await fixture(owner.id,ownerToken);await fixture(other.id,otherToken);await fixture(emptyOwner.id,emptyToken)
  await db.query("INSERT INTO admin_accounts(id,email_normalized,display_name,password_hash) VALUES($1,$2,'Synthetic admin','not-a-login-hash')",[admin.id,'assignment-admin-'+admin.id+'@example.test'])
  await db.query("INSERT INTO admin_sessions(id,admin_id,token_hash,expires_at) VALUES($1,$2,$3,now()+interval '1 hour')",[randomUUID(),admin.id,hashSessionToken(adminToken)])
  await db.query('COMMIT');await db.query('BEGIN')
  const ownProtocol=await protocolRepository(db).createPublishedProtocol(owner,{title:'Synthetic protocol',stageTitles:['First','Second']})
  const otherProtocol=await protocolRepository(db).createPublishedProtocol(other,{title:'Foreign protocol',stageTitles:['Foreign']})
  linked=await linkedCard(owner,ownProtocol.versionId,ownProtocol.stages[1]!.id)
  second=await linkedCard(owner,ownProtocol.versionId,ownProtocol.stages[0]!.id,linked)
  foreignLinked=await linkedCard(other,otherProtocol.versionId,otherProtocol.stages[0]!.id)
  unlinked=(await clientCardRepository(db).create(owner.id,{protocolVersionId:ownProtocol.versionId,stageId:ownProtocol.stages[0]!.id,clientRequestId:randomUUID()})).card.id
  qText=randomUUID();qChoice=randomUUID();qNumber=randomUUID()
  const templateRepo=testTemplateRepository(db),draft=await templateRepo.createBlankDraft(owner)
  const saved=await templateRepo.saveDraft(owner,draft.templateId,{expectedRevision:draft.revision,expectedBaseVersionId:draft.baseVersionId,title:'Synthetic V1',author:'',instructions:'Generic directions',questions:[
    {id:qText,type:'TEXT',prompt:'Generic text',required:true},
    {id:qChoice,type:'SINGLE_CHOICE',prompt:'Generic choice',required:true,options:['Alpha','Beta']},
    {id:qNumber,type:'NUMBER',prompt:'Generic number',required:true,min:-5,max:5},
    {id:randomUUID(),type:'TEXT',prompt:'Optional generic text',required:false}]})
  ownVersion=await templateRepo.publishDraft(owner,saved.templateId,saved.revision,saved.baseVersionId)
  foreignVersion=await publish(other,'Foreign V1');globalVersion=await publish(admin,'Shared V1')
  const today=(await db.query("SELECT to_char((statement_timestamp() AT TIME ZONE 'Europe/Chisinau')::date,'YYYY-MM-DD') AS date")).rows[0].date
  schedule={mode:'single',total:1,firstDate:today,timeZone:'Europe/Chisinau',earlyOpeningDays:0}
  const assignment=assignmentService(db)
  firstBuiltId=(await assignment.create(owner.id,linked.cardId,built(ownVersion.versionId))).assignment.id
  firstExternalId=(await assignment.create(owner.id,linked.cardId,external())).assignment.id
  futureId=(await assignment.create(owner.id,linked.cardId,built(ownVersion.versionId,{...schedule,firstDate:addCalendarDays(schedule.firstDate,1)}))).assignment.id
  await startServer()
})
async function startServer(){
  const runAttempt:AttemptTransactionRunner=async work=>{
    await db.query('SAVEPOINT attempt_http')
    try{const result=await work(attemptService(db));await db.query('RELEASE SAVEPOINT attempt_http');return result}
    catch(e){await db.query('ROLLBACK TO SAVEPOINT attempt_http');await db.query('RELEASE SAVEPOINT attempt_http');throw e}
  }
  const runHistory:HistoryTransactionRunner=async work=>{
    await db.query('SAVEPOINT history_http')
    try{const result=await work(historyService(db));await db.query('RELEASE SAVEPOINT history_http');return result}
    catch(e){await db.query('ROLLBACK TO SAVEPOINT history_http');await db.query('RELEASE SAVEPOINT history_http');throw e}
  }
  const runExternal:ExternalTransactionRunner=async work=>{
    await db.query('SAVEPOINT external_http')
    try{const result=await work(externalService(db));await db.query('RELEASE SAVEPOINT external_http');return result}
    catch(e){await db.query('ROLLBACK TO SAVEPOINT external_http');await db.query('RELEASE SAVEPOINT external_http');throw e}
  }
  const runDashboard:DashboardTransactionRunner=async work=>{
    await db.query('SAVEPOINT dashboard_http')
    try{const result=await work(dashboardService(db));await db.query('RELEASE SAVEPOINT dashboard_http');return result}
    catch(e){await db.query('ROLLBACK TO SAVEPOINT dashboard_http');await db.query('RELEASE SAVEPOINT dashboard_http');throw e}
  }
  const stageRunner:StageTransitionRunner=async work=>{
    await db.query('SAVEPOINT stage_http')
    try{const result=await work(stageTransitionService(db));await db.query('RELEASE SAVEPOINT stage_http');return result}
    catch(e){await db.query('ROLLBACK TO SAVEPOINT stage_http');await db.query('RELEASE SAVEPOINT stage_http');throw e}
  }
  const intakeRunner:IntakeTransactionRunner=async work=>{
    await db.query('SAVEPOINT intake_http')
    try{const result=await work(intakeService(db));await db.query('RELEASE SAVEPOINT intake_http');return result}
    catch(e){await db.query('ROLLBACK TO SAVEPOINT intake_http');await db.query('RELEASE SAVEPOINT intake_http');throw e}
  }
  server=createServer(createApp(undefined,undefined,undefined,undefined,runner,runAttempt,runHistory,runExternal,runDashboard,stageRunner,intakeRunner))
  await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)})
  const addr=server.address();assert.ok(addr&&typeof addr!=='string');url='http://127.0.0.1:'+addr.port
}
after(async()=>{
  try{
    if(server?.listening)await new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve()))
    if(db){
      await db.query('ROLLBACK');await auditService.flush();await verify(db);await db.query('BEGIN')
      try{await db.query('DELETE FROM audit_logs WHERE request_id=ANY($1::uuid[])',[[...ids]])
        await db.query('DELETE FROM admin_sessions WHERE admin_id=$1',[admin.id])
        await db.query('DELETE FROM admin_accounts WHERE id=$1',[admin.id])
        await db.query('DELETE FROM auth_sessions WHERE user_id=ANY($1::uuid[])',[[owner.id,other.id,emptyOwner.id]])
        await db.query('DELETE FROM users WHERE id=ANY($1::uuid[])',[[owner.id,other.id,emptyOwner.id]]);await db.query('COMMIT')
      }catch(e){await db.query('ROLLBACK');throw e}
      for(const table of tables)assert.equal((await db.query('SELECT count(*)::int n FROM '+table)).rows[0].n,0)
    }
  }finally{db?.release();await Promise.all([pool.end(),auditPool.end()])}
})
const psych=(actor=owner,token=ownerToken)=>({Cookie:'pf_session='+token,'X-Expected-Psychologist-Id':actor.id})
const client=(actor=linked)=>({Cookie:actor.cookie,'X-Expected-Client-Id':actor.clientId})
const psychPath=(cardId=linked.cardId)=>root+'/'+cardId+'/assignments'
const clientPath=(membershipId=linked.membershipId)=>clientRoot+'/'+membershipId+'/assignments'
async function req(path:string,body?:unknown,extra:Record<string,string>={},method?:string){
  const r=await fetch(url+path,{method:method??(body===undefined?'GET':'POST'),headers:{Origin:origin,'Content-Type':'application/json',...extra},body:body===undefined?undefined:JSON.stringify(body)})
  ids.add(r.headers.get('X-Request-Id')!);assert.equal(r.headers.get('Cache-Control'),'no-store');assert.equal(r.headers.get('Referrer-Policy'),'no-referrer')
  return r
}
async function denied(r:Response,status:number,code:string){assert.equal(r.status,status);assert.equal((await r.json()).error.code,code)}
function built(versionId:string,custom:AssignmentInput['schedule']=schedule):AssignmentInput{
  return {clientRequestId:randomUUID(),schedule:custom,source:{kind:'BUILT_IN',versionId,resultVisibility:'AFTER_REVIEW'}}
}
const external=():AssignmentInput=>({clientRequestId:randomUUID(),schedule,source:{kind:'EXTERNAL',title:'Synthetic external',url:'https://example.org/synthetic#generic',sourceNote:'Psych-only source note'}})


const ac=(id=firstBuiltId,membership=linked.membershipId)=>clientPath(membership)+'/'+id+'/attempt'
const ap=(id=firstBuiltId,card=linked.cardId)=>psychPath(card)+'/'+id+'/attempt'
const patch=(body:unknown,actor=linked,path=ac())=>req(path,body,client(actor),'PATCH')
test('dashboard empty and initial real scoped metrics, link-only and future availability; role/actor/query guards',async()=>{
  const path='/api/v1/psychologist/dashboard'
  await denied(await req(path),401,'UNAUTHENTICATED')
  await denied(await req(path,undefined,client()),401,'UNAUTHENTICATED')
  await denied(await req(path,undefined,{Cookie:'pf_admin_session='+adminToken,'X-Expected-Psychologist-Id':owner.id}),401,'UNAUTHENTICATED')
  await denied(await req(path,undefined,{...psych(),'X-Expected-Psychologist-Id':other.id}),409,'SESSION_CHANGED')
  await denied(await req(path+'?owner='+other.id,undefined,psych()),422,'VALIDATION_ERROR')
  const emptyResp=await req(path,undefined,psych(emptyOwner,emptyToken));assert.equal(emptyResp.status,200)
  assert.deepEqual(await emptyResp.json(),{metrics:{linkedClients:0,assignments:0,completedPassages:0,activeInvitations:0},clients:[],recentAssignments:[]})
  const response=await req(path,undefined,psych());assert.equal(response.status,200);const data=await response.json()
  assert.deepEqual(data.metrics,{linkedClients:2,assignments:3,completedPassages:0,activeInvitations:1})
  assert.equal(data.clients.length,2);assert.ok(data.clients.every((c:{cardId:string})=>[linked.cardId,second.cardId].includes(c.cardId)))
  assert.ok(data.recentAssignments.every((a:{cardId:string})=>a.cardId===linked.cardId))
  const link=data.recentAssignments.find((a:{assignmentId:string})=>a.assignmentId===firstExternalId)
  assert.equal(link.linkOnly,true);assert.equal(link.completed,null);assert.equal(link.total,1);assert.equal(link.availability,'AVAILABLE')
  const future=data.recentAssignments.find((a:{assignmentId:string})=>a.assignmentId===futureId)
  assert.equal(future.availability,'NOT_YET_OPEN');assert.equal(future.completed,0);assert.equal(future.nextPlannedDate,addCalendarDays(schedule.firstDate,1))
  assert.doesNotMatch(JSON.stringify(data),/https:\/\/|sourceNote|answer|tokenHash|codeHash|invitationId|login/i)
  const foreign=await req(path,undefined,psych(other,otherToken));assert.equal(foreign.status,200)
  assert.deepEqual((await foreign.json()).metrics,{linkedClients:1,assignments:0,completedPassages:0,activeInvitations:0})
})
test('opened exact built-in only, actual client actor / membership, explicit start and replay, owner draft hidden',async()=>{
  await denied(await req(ac()),401,'UNAUTHENTICATED')
  await denied(await req(ac(),{}, {...client(),'X-Expected-Client-Id':foreignLinked.clientId}),409,'SESSION_CHANGED')
  await denied(await req(ac(),{},client(foreignLinked)),404,'NOT_FOUND')
  await denied(await req(ac(firstBuiltId,second.membershipId),{},client()),404,'NOT_FOUND')
  await denied(await req(ac(firstExternalId),{},client()),404,'NOT_FOUND')
  await denied(await req(ac(futureId),{},client()),409,'ASSIGNMENT_NOT_OPEN')
  await denied(await req(ac(),{}, {...client(),Origin:'https://foreign.invalid'}),403,'ORIGIN_FORBIDDEN')
  const before=await req(ac(),undefined,client());assert.equal(before.status,200);assert.deepEqual(await before.json(),{attempt:null})
  assert.deepEqual(await (await req(ap(),undefined,psych())).json(),{attempt:null})
  const first=await req(ac(),{},client());assert.equal(first.status,201)
  const a=(await first.json()).attempt;attemptIdValue=a.id
  assert.equal(a.status,'DRAFT');assert.equal(a.revision,1);assert.equal(a.position,0);assert.deepEqual(a.answers,[])
  const replay=await req(ac(),{},client());assert.equal(replay.status,200);assert.deepEqual((await replay.json()).attempt,a)
  assert.deepEqual(await (await req(ap(),undefined,psych())).json(),{attempt:null})
  await denied(await req(ap(),undefined,psych(other,otherToken)),404,'NOT_FOUND')
  assert.equal((await db.query('SELECT count(*)::int n FROM client_test_attempts')).rows[0].n,1)
})
test('strict canonical answer shape, valid numeric zero, position persisted and invalid draft inputs rejected',async()=>{
  const partial:Answer[]=[{questionId:qNumber,type:'NUMBER',value:0}]
  const bad=[
    {expectedRevision:1,position:4,answers:partial},
    {expectedRevision:1,position:0,answers:[{questionId:randomUUID(),type:'TEXT',value:'Unknown'}]},
    {expectedRevision:1,position:0,answers:[{questionId:qText,type:'NUMBER',value:0}]},
    {expectedRevision:1,position:0,answers:[{questionId:qText,type:'TEXT',value:'  '}]},
    {expectedRevision:1,position:0,answers:[{questionId:qChoice,type:'SINGLE_CHOICE',value:2}]},
    {expectedRevision:1,position:0,answers:[{questionId:qNumber,type:'NUMBER',value:5.5}]},
    {expectedRevision:1,position:0,answers:[partial[0],partial[0]]},
    {expectedRevision:1,position:0,answers:[{questionId:qText,type:'TEXT',value:'Synthetic',score:3}]},
    {expectedRevision:1,position:0,answers:[{questionId:qText,type:'TEXT',value:'x'.repeat(2001)}]},
  ]
  for(const input of bad)await denied(await patch(input),422,'VALIDATION_ERROR')
  const saved=await patch({expectedRevision:1,position:2,answers:partial});assert.equal(saved.status,200)
  const draft=(await saved.json()).attempt;assert.equal(draft.revision,2);assert.equal(draft.position,2);assert.deepEqual(draft.answers,partial)
  const reload=await req(ac(),undefined,client());assert.deepEqual((await reload.json()).attempt,draft)
  const replay=await patch({expectedRevision:1,position:2,answers:partial});assert.equal(replay.status,200);assert.deepEqual((await replay.json()).attempt,draft)
  await denied(await patch({expectedRevision:1,position:1,answers:partial}),409,'ATTEMPT_CONFLICT')
  const incomplete=await req(ac()+'/submit',{expectedRevision:2},client());assert.equal(incomplete.status,422)
  const err=(await incomplete.json()).error;assert.equal(err.code,'ATTEMPT_INCOMPLETE');assert.deepEqual(err.fields,{[qText]:'REQUIRED',[qChoice]:'REQUIRED'})
  assert.deepEqual((await (await req(ac(),undefined,client())).json()).attempt,draft)
  assert.deepEqual(await (await req(ap(),undefined,psych())).json(),{attempt:null})
})
test('pinned V1 draft, canonical order/replay, immutable submission, owner sees submitted only and client sees no answers',async()=>{
  const repo=testTemplateRepository(db),draft=await repo.startDraft(owner,ownVersion.templateId,ownVersion.versionId)
  const saved=await repo.saveDraft(owner,draft.templateId,{expectedRevision:draft.revision,expectedBaseVersionId:draft.baseVersionId,title:'Synthetic V2',author:'',instructions:'Changed',questions:[{id:randomUUID(),type:'TEXT',prompt:'Different question',required:true}]})
  await repo.publishDraft(owner,saved.templateId,saved.revision,saved.baseVersionId)
  const answers:Answer[]=[{questionId:qNumber,type:'NUMBER',value:0},{questionId:qChoice,type:'SINGLE_CHOICE',value:1},{questionId:qText,type:'TEXT',value:'  Fictional response  '}]
  const response=await patch({expectedRevision:2,position:1,answers});assert.equal(response.status,200)
  const draft3=(await response.json()).attempt;assert.equal(draft3.revision,3);assert.equal(draft3.position,1)
  assert.deepEqual(draft3.answers,[{questionId:qText,type:'TEXT',value:'Fictional response'},answers[1],answers[0]])
  const noOp=await patch({expectedRevision:3,position:1,answers});assert.equal(noOp.status,200);assert.deepEqual((await noOp.json()).attempt,draft3)
  const replay=await patch({expectedRevision:2,position:1,answers:[...answers].reverse()});assert.equal(replay.status,200);assert.deepEqual((await replay.json()).attempt,draft3)
  await denied(await req(ac()+'/submit',{expectedRevision:2},client()),409,'ATTEMPT_CONFLICT')
  const submitted=await req(ac()+'/submit',{expectedRevision:3},client());assert.equal(submitted.status,200)
  const completion=(await submitted.json()).attempt;completedRevision=completion.revision
  assert.equal(completion.status,'SUBMITTED');assert.equal(completion.id,attemptIdValue);assert.equal(completedRevision,4);assert.deepEqual(completion.answers,[]);assert.ok(completion.submittedAt)
  const retry=await req(ac()+'/submit',{expectedRevision:3},client());assert.equal(retry.status,200);assert.deepEqual((await retry.json()).attempt,completion)
  await denied(await req(ac()+'/submit',{expectedRevision:4},client()),409,'ATTEMPT_CONFLICT')
  await denied(await patch({expectedRevision:4,position:0,answers:[]}),409,'ATTEMPT_CONFLICT')
  const read=await req(ac(),undefined,client());assert.deepEqual((await read.json()).attempt,completion)
  const completedDetail=await req(clientPath()+'/'+firstBuiltId,undefined,client());assert.equal(completedDetail.status,200);const completedSchedule=(await completedDetail.json()).assignment.schedule;assert.equal(completedSchedule.availability,'CLOSED');assert.equal(completedSchedule.submittedAt,completion.submittedAt);assert.equal(completedSchedule.nextPlannedDate,null)
  const startAgain=await req(ac(),{},client());assert.equal(startAgain.status,200);assert.deepEqual((await startAgain.json()).attempt,completion)
  const reviewed=await req(ap(),undefined,psych());assert.equal(reviewed.status,200)
  const psychResult=(await reviewed.json()).attempt;assert.equal(psychResult.status,'SUBMITTED');assert.deepEqual(psychResult.answers,draft3.answers)
  assert.equal(psychResult.content.title,'Synthetic V1');assert.equal(psychResult.content.questions[1].prompt,'Generic choice')
  assert.ok(!('position' in psychResult));assert.ok(!('score' in psychResult))
  await denied(await req(ap(),undefined,psych(other,otherToken)),404,'NOT_FOUND')
  await denied(await req(ap(firstExternalId),undefined,psych()),404,'NOT_FOUND')
  await db.query('SAVEPOINT complete_immutable')
  await assert.rejects(db.query("UPDATE client_test_attempts SET answers='[]',revision=revision+1 WHERE id=$1",[attemptIdValue]))
  await db.query('ROLLBACK TO SAVEPOINT complete_immutable')
  assert.equal((await db.query('SELECT count(*)::int n FROM client_test_attempts')).rows[0].n,1)
})
test('invalid imported question JSON cannot start; direct submitted insert cannot bypass lifecycle',async()=>{
  const badId=randomUUID()
  await db.query("INSERT INTO test_template_versions(id,template_id,version_number,title,questions) VALUES($1,$2,99,'Synthetic corrupt input',$3::jsonb)",[badId,ownVersion.templateId,JSON.stringify([{id:randomUUID(),type:'TEXT',required:true,prompt:'Generic',score:1}])])
  const corrupted=await assignmentService(db).create(owner.id,linked.cardId,built(badId))
  await denied(await req(ac(corrupted.assignment.id),{},client()),404,'NOT_FOUND')
  assert.equal((await db.query('SELECT count(*)::int n FROM client_test_attempts WHERE assignment_id=$1',[corrupted.assignment.id])).rows[0].n,0)
  await db.query('SAVEPOINT invalid_direct_submit')
  await assert.rejects(db.query(`INSERT INTO client_test_attempts(id,assignment_id,membership_id,test_version_id,protocol_version_id,stage_id,status,submitted_at)
    SELECT $1,a.id,$2,a.test_version_id,a.protocol_version_id,a.stage_id,'SUBMITTED',statement_timestamp()
    FROM client_test_assignments a WHERE a.id=$3`,[randomUUID(),linked.membershipId,corrupted.assignment.id]))
  await db.query('ROLLBACK TO SAVEPOINT invalid_direct_submit')
})

test('real concurrent start, draft CAS and submit replay serialize exactly one attempt',async()=>{
  const name='attempt_race_'+randomUUID().replaceAll('-','')
  assert.match(name,/^attempt_race_[a-f0-9]{32}$/)
  const a=await pool.connect(),b=await pool.connect();let created=false,pending:Promise<unknown>|undefined
  try{
    await verify(a);await verify(b);await a.query('CREATE SCHEMA "'+name+'"');created=true
    await a.query('SET search_path TO "'+name+'"');await b.query('SET search_path TO "'+name+'"')
    assert.equal((await a.query('SELECT current_schema() schema')).rows[0].schema,name);assert.equal((await b.query('SELECT current_schema() schema')).rows[0].schema,name)
    await a.query(`CREATE TABLE users(id uuid PRIMARY KEY); CREATE TABLE protocol_stages(version_id uuid,id uuid,PRIMARY KEY(version_id,id));
      CREATE TABLE client_accounts(id uuid PRIMARY KEY,login text,password_hash text,recovery_hash text,credential_version int);
      CREATE TABLE client_sessions(id uuid PRIMARY KEY,client_id uuid,credential_version int,token_hash bytea,expires_at timestamptz,revoked_at timestamptz);
      CREATE TABLE client_memberships(id uuid PRIMARY KEY,card_id uuid,client_id uuid,invitation_id uuid);
      CREATE TABLE client_invitations(id uuid PRIMARY KEY,card_id uuid,consumed_at timestamptz,revoked_at timestamptz);
      CREATE TABLE test_template_versions(id uuid PRIMARY KEY,kind text,title text,author text,instructions text,questions jsonb,scoring_plan jsonb);
      CREATE TABLE client_test_assignment_finishes(assignment_id uuid PRIMARY KEY,finished_at timestamptz);
      CREATE TABLE client_test_assignments(id uuid PRIMARY KEY,card_id uuid,owner_psychologist_id uuid,kind text,test_version_id uuid,
        protocol_version_id uuid,stage_id uuid,time_zone text,opens_on date,first_date date,early_opening_days integer);`)
    const migrationPath='../migrations/1797682128554_create-client-test-attempts.mjs'
    const migration=await import(migrationPath) as {up(pgm:{sql(s:string):void}):void}
    let sql='';migration.up({sql(s){sql=s}});assert.ok(sql);await a.query(sql)
    const actor=randomUUID(),membership=randomUUID(),card=randomUUID(),invite=randomUUID(),version=randomUUID(),protocol=randomUUID(),stage=randomUUID(),assignment=randomUUID(),question=randomUUID()
    const token=randomBytes(32).toString('base64url')
    const tokenHash=createHash('sha256').update('client-session-v1\0').update(Buffer.from(token,'base64url')).digest()
    await a.query("INSERT INTO client_accounts VALUES($1,'CL-0000000000000000','Synthetic','Synthetic',1)",[actor])
    await a.query("INSERT INTO client_sessions VALUES($1,$2,1,$3,now()+interval '1 hour',NULL)",[randomUUID(),actor,tokenHash])
    await a.query('INSERT INTO protocol_stages VALUES($1,$2)',[protocol,stage])
    await a.query('CREATE TABLE client_cards(id uuid PRIMARY KEY,owner_psychologist_id uuid,protocol_version_id uuid,stage_id uuid)')
    await a.query('INSERT INTO client_cards VALUES($1,NULL,$2,$3)',[card,protocol,stage])
    await a.query('INSERT INTO client_invitations VALUES($1,$2,now(),NULL)',[invite,card])
    await a.query('INSERT INTO client_memberships VALUES($1,$2,$3,$4)',[membership,card,actor,invite])
    await a.query("INSERT INTO test_template_versions VALUES($1,'UNSCORED','Synthetic race','','',$2::jsonb)",[version,JSON.stringify([{id:question,type:'NUMBER',prompt:'Generic race value',required:true,min:-5,max:5}])])
    await a.query("INSERT INTO client_test_assignments VALUES($1,$2,$3,'BUILT_IN',$4,$5,$6,'UTC',DATE '2000-01-01',DATE '2000-01-01',0)",[assignment,card,randomUUID(),version,protocol,stage])
    // Legacy submitted row created before migration 11; compare every original
    // column after backfill without reading or rewriting it in the migration.
    const legacyAssignment=randomUUID(),legacyAttempt=randomUUID()
    await a.query("INSERT INTO client_test_assignments VALUES($1,$2,$3,'BUILT_IN',$4,$5,$6,'UTC',DATE '2000-01-01',DATE '2000-01-01',0)",[legacyAssignment,card,randomUUID(),version,protocol,stage])
    await a.query('INSERT INTO client_test_attempts(id,assignment_id,membership_id,test_version_id,protocol_version_id,stage_id) VALUES($1,$2,$3,$4,$5,$6)',[legacyAttempt,legacyAssignment,membership,version,protocol,stage])
    await a.query("UPDATE client_test_attempts SET answers=$2::jsonb,revision=2 WHERE id=$1",[legacyAttempt,JSON.stringify([{questionId:question,type:'NUMBER',value:0}])])
    await a.query("UPDATE client_test_attempts SET status='SUBMITTED',revision=3 WHERE id=$1",[legacyAttempt])
    const legacyBefore=(await a.query('SELECT to_jsonb(t) snapshot FROM client_test_attempts t WHERE id=$1',[legacyAttempt])).rows[0].snapshot
    const occurrenceMigrationPath='../migrations/1797682128555_create-client-test-occurrences.mjs'
    const occurrenceMigration=await import(occurrenceMigrationPath) as {up(pgm:{sql(s:string):void}):void}
    sql='';occurrenceMigration.up({sql(s){sql=s}});assert.ok(sql);await a.query(sql)
    const legacyAfter=(await a.query('SELECT to_jsonb(t) snapshot FROM client_test_attempts t WHERE id=$1',[legacyAttempt])).rows[0].snapshot
    assert.equal(legacyAfter.slot_no,1);delete legacyAfter.slot_no;assert.deepEqual(legacyAfter,legacyBefore)
    assert.equal((await a.query('SELECT count(*)::int n FROM client_test_occurrences WHERE assignment_id=$1 AND slot_no=1',[legacyAssignment])).rows[0].n,1)
    const decisionMigrationPath='../migrations/1797682128556_create-client-test-occurrence-decisions.mjs'
    const decisionMigration=await import(decisionMigrationPath) as {up(pgm:{sql(s:string):void}):void}
    sql='';decisionMigration.up({sql(s){sql=s}});assert.ok(sql);await a.query(sql)
    const legacyFinal=(await a.query('SELECT to_jsonb(t) snapshot FROM client_test_attempts t WHERE id=$1',[legacyAttempt])).rows[0].snapshot
    assert.equal(legacyFinal.slot_no,1);delete legacyFinal.slot_no;assert.deepEqual(legacyFinal,legacyBefore)
    const pid=(await b.query('SELECT pg_backend_pid() pid')).rows[0].pid
    async function waitBlocked(){
      for(let i=0;i<60;i++){
        await a.query('SELECT pg_stat_clear_snapshot()')
        const wait=(await a.query('SELECT wait_event_type FROM pg_stat_activity WHERE pid=$1',[pid])).rows[0]
        if(wait?.wait_event_type==='Lock')return
        await new Promise(resolve=>setTimeout(resolve,50))
      }
      assert.fail('Second transaction did not wait on session/account/assignment lock')
    }
    await a.query('BEGIN');await b.query('BEGIN')
    const first=await attemptService(a).start(token,actor,membership,assignment);assert.equal(first.created,true)
    const next=attemptService(b).start(token,actor,membership,assignment);pending=next;void next.catch(()=>undefined)
    await waitBlocked();await a.query('COMMIT')
    const again=await next;pending=undefined;assert.equal(again.created,false);assert.equal(again.attempt.id,first.attempt.id)
    await b.query('COMMIT')
    await a.query('BEGIN');await b.query('BEGIN')
    const draft=await attemptService(a).save(token,actor,membership,assignment,{expectedRevision:1,position:0,answers:[{questionId:question,type:'NUMBER',value:0}]})
    assert.equal(draft.attempt.revision,2)
    const stale=attemptService(b).save(token,actor,membership,assignment,{expectedRevision:1,position:0,answers:[{questionId:question,type:'NUMBER',value:2.5}]})
    pending=stale;void stale.catch(()=>undefined);await waitBlocked();await a.query('COMMIT')
    await assert.rejects(stale,{message:'ATTEMPT_CONFLICT'});pending=undefined;await b.query('ROLLBACK')
    await a.query('BEGIN');await b.query('BEGIN')
    const submitted=await attemptService(a).submit(token,actor,membership,assignment,2);assert.equal(submitted.attempt.status,'SUBMITTED')
    const replay=attemptService(b).submit(token,actor,membership,assignment,2);pending=replay;void replay.catch(()=>undefined)
    await waitBlocked();await a.query('COMMIT')
    assert.deepEqual(await replay,submitted);pending=undefined;await b.query('COMMIT')
    const rows=(await a.query('SELECT status,revision,answers FROM client_test_attempts WHERE assignment_id=$1',[assignment])).rows
    assert.equal(rows.length,1);assert.equal(rows[0].revision,3);assert.equal(rows[0].status,'SUBMITTED');assert.deepEqual(rows[0].answers,[{questionId:question,type:'NUMBER',value:0}])
    // Actual after-completion race materializes exactly one next row using
    // the real submitted_at date, not original planned date or a retry time.
    const recurring=randomUUID(),oldDate='2000-01-01'
    await a.query("INSERT INTO client_test_assignments(id,card_id,owner_psychologist_id,kind,test_version_id,protocol_version_id,stage_id,time_zone,opens_on,first_date,early_opening_days,schedule_mode,total_slots,interval_days) VALUES($1,$2,$3,'BUILT_IN',$4,$5,$6,'UTC',$7::date-1,$7::date,1,'afterCompletion',2,1)",[recurring,card,randomUUID(),version,protocol,stage,oldDate])
    const slot1=(await a.query('SELECT id FROM client_test_occurrences WHERE assignment_id=$1 AND slot_no=1',[recurring])).rows[0].id
    await a.query('BEGIN');const recurringStart=await attemptService(a).start(token,actor,membership,recurring,slot1);assert.equal(recurringStart.created,true)
    await attemptService(a).save(token,actor,membership,recurring,{expectedRevision:1,position:0,answers:[{questionId:question,type:'NUMBER',value:0}]},slot1)
    await a.query('COMMIT')
    await a.query('BEGIN');await b.query('BEGIN')
    const recurringSubmit=await attemptService(a).submit(token,actor,membership,recurring,2,slot1);assert.equal(recurringSubmit.attempt.status,'SUBMITTED')
    const retryRecurring=attemptService(b).submit(token,actor,membership,recurring,2,slot1);pending=retryRecurring;void retryRecurring.catch(()=>undefined)
    await waitBlocked();await a.query('COMMIT');assert.deepEqual(await retryRecurring,recurringSubmit);pending=undefined;await b.query('COMMIT')
    const generated=(await a.query("SELECT slot_no,id,to_char(planned_date,'YYYY-MM-DD') planned FROM client_test_occurrences WHERE assignment_id=$1 ORDER BY slot_no",[recurring])).rows
    assert.equal(generated.length,2);assert.equal(generated[1].slot_no,2)
    const completedDate=(await a.query("SELECT to_char((submitted_at AT TIME ZONE 'UTC')::date,'YYYY-MM-DD') AS civil_day FROM client_test_attempts WHERE assignment_id=$1 AND slot_no=1",[recurring])).rows[0].civil_day
    assert.equal(generated[1].planned,addCalendarDays(completedDate,1));assert.notEqual(generated[1].planned,addCalendarDays(oldDate,1))
    await a.query('BEGIN');const slot2=await attemptService(a).start(token,actor,membership,recurring,generated[1].id);assert.equal(slot2.created,true);await a.query('COMMIT')
    assert.equal((await a.query("SELECT count(*)::int n FROM client_test_attempts WHERE assignment_id=$1 AND status='DRAFT'",[recurring])).rows[0].n,1)

    // Calendar adjacent start blocks behind actor/assignment until first
    // slot is atomically submitted, then only next becomes eligible.
    const calendar=randomUUID(),today=(await a.query("SELECT to_char((statement_timestamp() AT TIME ZONE 'UTC')::date,'YYYY-MM-DD') AS civil_day")).rows[0].civil_day
    const planned=addCalendarDays(today,1)
    await a.query("INSERT INTO client_test_assignments(id,card_id,owner_psychologist_id,kind,test_version_id,protocol_version_id,stage_id,time_zone,opens_on,first_date,early_opening_days,schedule_mode,total_slots,interval_days,missed_policy) VALUES($1,$2,$3,'BUILT_IN',$4,$5,$6,'UTC',$7::date-2,$7::date,2,'calendar',2,1,'continue')",[calendar,card,randomUUID(),version,protocol,stage,planned])
    const calendarSlots=(await a.query('SELECT id FROM client_test_occurrences WHERE assignment_id=$1 ORDER BY slot_no',[calendar])).rows
    await b.query('BEGIN');await assert.rejects(attemptService(b).start(token,actor,membership,calendar,calendarSlots[1].id),{message:'NOT_FOUND'});await b.query('ROLLBACK')
    await a.query('BEGIN');await attemptService(a).start(token,actor,membership,calendar,calendarSlots[0].id)
    await attemptService(a).save(token,actor,membership,calendar,{expectedRevision:1,position:0,answers:[{questionId:question,type:'NUMBER',value:0}]},calendarSlots[0].id)
    await a.query('COMMIT')
    await a.query('BEGIN');await b.query('BEGIN')
    await attemptService(a).submit(token,actor,membership,calendar,2,calendarSlots[0].id)
    const adjacent=attemptService(b).start(token,actor,membership,calendar,calendarSlots[1].id);pending=adjacent;void adjacent.catch(()=>undefined)
    await waitBlocked();await a.query('COMMIT');const adjacentStart=await adjacent;pending=undefined;assert.equal(adjacentStart.created,true);await b.query('COMMIT')
    assert.equal((await a.query("SELECT count(*)::int n FROM client_test_attempts WHERE assignment_id=$1 AND status='DRAFT'",[calendar])).rows[0].n,1)
    // Add only the owner/read-projection columns to this disposable schema
    // so the real decision service can contend with the real client service.
    const therapist=randomUUID()
    await a.query('INSERT INTO users VALUES($1)',[therapist])
    await a.query('UPDATE client_cards SET owner_psychologist_id=$2 WHERE id=$1',[card,therapist])
    await a.query('ALTER TABLE test_template_versions ADD COLUMN version_number integer NOT NULL DEFAULT 1')
    await a.query("ALTER TABLE client_test_assignments ADD COLUMN client_request_id uuid,ADD COLUMN created_at timestamptz NOT NULL DEFAULT now(),ADD COLUMN result_visibility text DEFAULT 'FULL',ADD COLUMN external_title text,ADD COLUMN external_url text,ADD COLUMN external_source_note text")
    await a.query('ALTER TABLE client_test_assignments ADD COLUMN external_method_version_id uuid,ADD COLUMN external_catalog_version_id uuid; CREATE TABLE external_catalog_blocked_urls(url text,released_at timestamptz); CREATE TABLE client_external_results(assignment_id uuid PRIMARY KEY)')
    async function seedPaused(id:string){
      const first=addCalendarDays(today,-7)
      await a.query("INSERT INTO client_test_assignments(id,card_id,owner_psychologist_id,kind,test_version_id,protocol_version_id,stage_id,time_zone,opens_on,first_date,early_opening_days,schedule_mode,total_slots,interval_days,missed_policy) VALUES($1,$2,$3,'BUILT_IN',$4,$5,$6,'UTC',$7::date,$7::date,0,'calendar',3,7,'pause')",[id,card,therapist,version,protocol,stage,first])
      return (await a.query('SELECT id FROM client_test_occurrences WHERE assignment_id=$1 ORDER BY slot_no',[id])).rows
    }
    const pausedAssignment=randomUUID(),pausedSlots=await seedPaused(pausedAssignment)
    const cancel={kind:'CANCEL' as const,expectedRevision:0,clientRequestId:randomUUID()}
    await a.query('BEGIN');await b.query('BEGIN')
    const decision=await assignmentService(a).decideOccurrence(therapist,card,pausedAssignment,pausedSlots[0].id,cancel)
    assert.equal(decision.series.cancelled,1)
    const resumed=attemptService(b).start(token,actor,membership,pausedAssignment,pausedSlots[1].id);pending=resumed;void resumed.catch(()=>undefined)
    await waitBlocked();await a.query('COMMIT');assert.equal((await resumed).created,true);pending=undefined;await b.query('COMMIT')
    assert.equal((await a.query('SELECT count(*)::int n FROM client_test_occurrence_decisions WHERE assignment_id=$1',[pausedAssignment])).rows[0].n,1)
    const duplicateAssignment=randomUUID(),duplicateSlots=await seedPaused(duplicateAssignment)
    await a.query('BEGIN');await b.query('BEGIN')
    const one=await assignmentService(a).decideOccurrence(therapist,card,duplicateAssignment,duplicateSlots[0].id,cancel)
    const duplicate=assignmentService(b).decideOccurrence(therapist,card,duplicateAssignment,duplicateSlots[0].id,cancel);pending=duplicate;void duplicate.catch(()=>undefined)
    await waitBlocked();await a.query('COMMIT');const duplicateResult=await duplicate;pending=undefined;await b.query('COMMIT')
    assert.equal(duplicateResult.created,false);assert.equal(duplicateResult.decision.id,one.decision.id)
    assert.equal((await a.query('SELECT count(*)::int n FROM client_test_occurrence_decisions WHERE assignment_id=$1',[duplicateAssignment])).rows[0].n,1)

    // Historical missed draft fixture: create an ordinary valid draft first,
    // then construct a historical recurring schedule in this isolated minimal
    // fixture (not a production update). No guard is disabled and no clock
    // is altered. Exercise real transfer decision and same attempt after it.
    const historical=randomUUID(),historicalFirst=addCalendarDays(today,-7)
    await a.query("INSERT INTO client_test_assignments(id,card_id,owner_psychologist_id,kind,test_version_id,protocol_version_id,stage_id,time_zone,opens_on,first_date,early_opening_days) VALUES($1,$2,$3,'BUILT_IN',$4,$5,$6,'UTC',$7::date-2,$7::date,2)",[historical,card,therapist,version,protocol,stage,historicalFirst])
    await a.query('BEGIN')
    const historicalStart=await attemptService(a).start(token,actor,membership,historical)
    const historicalSaved=await attemptService(a).save(token,actor,membership,historical,{expectedRevision:1,position:0,answers:[{questionId:question,type:'NUMBER',value:0}]})
    await a.query('COMMIT')
    assert.equal(historicalSaved.attempt.revision,2)
    await a.query("UPDATE client_test_assignments SET schedule_mode='calendar',total_slots=3,interval_days=7,missed_policy='continue' WHERE id=$1",[historical])
    for(const slotNo of [2,3])await a.query('INSERT INTO client_test_occurrences(assignment_id,slot_no,planned_date,opens_on) VALUES($1,$2,$3::date,$3::date-2)',[historical,slotNo,addCalendarDays(historicalFirst,(slotNo-1)*7)])
    const hs=(await a.query('SELECT id FROM client_test_occurrences WHERE assignment_id=$1 ORDER BY slot_no',[historical])).rows
    await a.query('BEGIN');await assert.rejects(attemptService(a).start(token,actor,membership,historical,hs[0].id),{message:'NOT_FOUND'});await a.query('ROLLBACK')
    await a.query('BEGIN');await attemptService(a).start(token,actor,membership,historical,hs[1].id)
    await attemptService(a).save(token,actor,membership,historical,{expectedRevision:1,position:0,answers:[{questionId:question,type:'NUMBER',value:0}]},hs[1].id)
    await attemptService(a).submit(token,actor,membership,historical,2,hs[1].id);await a.query('COMMIT')
    await a.query('BEGIN')
    const chosen=await assignmentService(a).decideOccurrence(therapist,card,historical,hs[0].id,{kind:'TRANSFER',expectedRevision:0,clientRequestId:randomUUID(),plannedDate:addCalendarDays(today,1)})
    assert.equal(chosen.series.nextOccurrenceId,hs[0].id);await a.query('COMMIT')
    await a.query('BEGIN');const resumedHistorical=await attemptService(a).start(token,actor,membership,historical,hs[0].id);await a.query('COMMIT')
    assert.equal(resumedHistorical.created,false);assert.equal(resumedHistorical.attempt.id,historicalStart.attempt.id)
    assert.equal(resumedHistorical.attempt.revision,historicalSaved.attempt.revision);assert.deepEqual(resumedHistorical.attempt.answers,historicalSaved.attempt.answers)

    // Exercise the migration and two independent transactions, including the
    // deferred constraint, timestamp FK and release while contending on the same row.
    await a.query(`ALTER TABLE users ADD COLUMN role text DEFAULT 'PSYCHOLOGIST',ADD COLUMN display_name text DEFAULT 'Synthetic',ADD COLUMN email_normalized text DEFAULT 'synthetic@example.test',ADD COLUMN password_hash text DEFAULT 'Synthetic';
      CREATE TABLE auth_sessions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid,token_hash text,revoked_at timestamptz,expires_at timestamptz,created_at timestamptz DEFAULT now());
      ALTER TABLE client_test_assignments ADD CONSTRAINT client_test_assignments_result_visibility_check
        CHECK(result_visibility IN ('FULL','AFTER_REVIEW'))`)
    const resultsPath='../migrations/1797682128558_create-client-test-results.mjs'
    const resultsMigration=await import(resultsPath) as {up(pgm:{sql(s:string):void}):void}
    sql='';resultsMigration.up({sql(s){sql=s}});assert.ok(sql);await a.query(sql)
    const lockMigration=await import('../migrations/1797682128563_create-psychologist-session-lock.mjs' as string) as {up(pgm:{sql(s:string):void}):void};let lockSql='';lockMigration.up({sql(value){lockSql=value}});await a.query(lockSql)
    const familyMigration=await import('../migrations/1797682128564_create-psychologist-session-family.mjs' as string) as {up(pgm:{sql(s:string):void}):void};let familySql='';familyMigration.up({sql(value){familySql=value}});await a.query(familySql)
    const scoredVersion=randomUUID(),scoredAssignment=randomUUID(),session=newSessionToken()
    await a.query("INSERT INTO auth_sessions(user_id,token_hash,revoked_at,expires_at) VALUES($1,$2,NULL,now()+interval '1 hour')",[therapist,hashSessionToken(session)])
    const plan={schemaVersion:1,templateVersionId:scoredVersion,scales:[{id:randomUUID(),aggregation:'SUM',terms:[
      {kind:'NUMBER',questionId:question,reverse:false,min:-5,max:5,coefficientMilli:1000}]}]}
    await a.query("INSERT INTO test_template_versions(id,kind,title,author,instructions,questions,scoring_plan) SELECT $1,'SCORED',title,author,instructions,questions,$2::jsonb FROM test_template_versions WHERE id=$3",[scoredVersion,JSON.stringify(plan),version])
    await a.query(`INSERT INTO client_test_assignments(id,card_id,owner_psychologist_id,kind,test_version_id,protocol_version_id,stage_id,time_zone,opens_on,first_date,early_opening_days,schedule_mode,total_slots,interval_days,result_visibility)
      VALUES($1,$2,$3,'BUILT_IN',$4,$5,$6,'UTC',$7::date-1,$7::date,1,'afterCompletion',2,1,'AFTER_REVIEW')`,
      [scoredAssignment,card,therapist,scoredVersion,protocol,stage,oldDate])
    const scoredSlot=(await a.query('SELECT id FROM client_test_occurrences WHERE assignment_id=$1',[scoredAssignment])).rows[0].id
    await a.query('BEGIN')
    const started=await attemptService(a).start(token,actor,membership,scoredAssignment,scoredSlot)
    await attemptService(a).save(token,actor,membership,scoredAssignment,{expectedRevision:1,position:0,answers:[{questionId:question,type:'NUMBER',value:0}]},scoredSlot)
    await a.query('COMMIT')
    await a.query('BEGIN')
    await a.query("UPDATE client_test_attempts SET status='SUBMITTED',revision=3 WHERE id=$1",[started.attempt.id])
    await assert.rejects(a.query('COMMIT'),{code:'23514'})
    await a.query('BEGIN');await b.query('BEGIN')
    const completed=await attemptService(a).submit(token,actor,membership,scoredAssignment,2,scoredSlot)
    const concurrent=attemptService(b).submit(token,actor,membership,scoredAssignment,2,scoredSlot)
    pending=concurrent;void concurrent.catch(()=>undefined);await waitBlocked();await a.query('COMMIT')
    assert.deepEqual(await concurrent,completed);pending=undefined;await b.query('COMMIT')
    assert.equal((await a.query('SELECT id FROM client_test_occurrences WHERE assignment_id=$1',[scoredAssignment])).rowCount,2)
    assert.equal((await a.query('SELECT attempt_id FROM client_test_results WHERE assignment_id=$1',[scoredAssignment])).rowCount,1)
    await a.query('BEGIN');await b.query('BEGIN')
    const released=await attemptService(a).releaseResult(session,therapist,card,scoredAssignment,scoredSlot)
    const releaseReplay=attemptService(b).releaseResult(session,therapist,card,scoredAssignment,scoredSlot)
    pending=releaseReplay;void releaseReplay.catch(()=>undefined);await waitBlocked();await a.query('COMMIT')
    assert.deepEqual(await releaseReplay,released);pending=undefined;await b.query('COMMIT')
    assert.equal((await a.query('SELECT attempt_id FROM client_test_result_releases WHERE attempt_id=$1',[started.attempt.id])).rowCount,1)
    // Apply the reviewed stage migration in this disposable schema after legacy
    // submissions. Their old row JSON stays identical; no completion backfill.
    await a.query(`ALTER TABLE client_cards ADD COLUMN number integer NOT NULL DEFAULT 1,
      ADD COLUMN client_create_request_id uuid NOT NULL DEFAULT gen_random_uuid(),ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
      ALTER TABLE protocol_stages ADD COLUMN title text NOT NULL DEFAULT 'Synthetic stage',ADD COLUMN position integer NOT NULL DEFAULT 1;
      CREATE TABLE protocol_versions(id uuid PRIMARY KEY,published_at timestamptz NOT NULL DEFAULT now());`)
    await a.query('INSERT INTO protocol_versions(id) VALUES($1)',[protocol])
    const nextStage=randomUUID()
    await a.query('INSERT INTO protocol_stages(version_id,id,title,position) VALUES($1,$2,$3,2)',[protocol,nextStage,'Next synthetic stage'])
    const preserved=(await a.query('SELECT to_jsonb(t) snapshot FROM client_test_attempts t WHERE id=$1',[legacyAttempt])).rows[0].snapshot
    const stageMigration=await import('../migrations/1797682128565_create-client-card-stage-transitions.mjs' as string) as {up(pgm:{sql(s:string):void}):void}
    let stageSql='';stageMigration.up({sql(value){stageSql=value}});await a.query(stageSql)
    await a.query('CREATE TRIGGER client_card_guard BEFORE INSERT OR UPDATE ON client_cards FOR EACH ROW EXECUTE FUNCTION guard_client_card()')
    await a.query('CREATE TABLE client_stage_transition_confirmations(transition_id uuid PRIMARY KEY,request_digest text,created_assignment_ids uuid[],continued_assignment_ids uuid[],finished_assignment_ids uuid[])')
    assert.deepEqual((await a.query('SELECT to_jsonb(t) snapshot FROM client_test_attempts t WHERE id=$1',[legacyAttempt])).rows[0].snapshot,preserved)
    assert.equal((await a.query('SELECT count(*)::int n FROM client_test_attempt_completion_context')).rows[0].n,0)
    const newAssignment=randomUUID()
    await a.query(`INSERT INTO client_test_assignments(id,card_id,owner_psychologist_id,kind,test_version_id,protocol_version_id,stage_id,time_zone,opens_on,first_date,early_opening_days,schedule_mode,total_slots,result_visibility)
      VALUES($1,$2,$3,'BUILT_IN',$4,$5,$6,'UTC',$7::date,$7::date,0,'single',1,'FULL')`,[newAssignment,card,therapist,version,protocol,stage,oldDate])
    await a.query('BEGIN');const draftStage=await attemptService(a).start(token,actor,membership,newAssignment)
    await attemptService(a).save(token,actor,membership,newAssignment,{expectedRevision:1,position:0,answers:[{questionId:question,type:'NUMBER',value:0}]});await a.query('COMMIT')
    await a.query('BEGIN');await b.query('BEGIN')
    const transitionInput={clientRequestId:randomUUID(),expectedStageRevision:1,targetStageId:nextStage}
    const changed=await stageTransitionService(a).confirm(session,therapist,card,transitionInput);assert.equal(changed.created,true)
    const submitting=attemptService(b).submit(token,actor,membership,newAssignment,2);pending=submitting;void submitting.catch(()=>undefined)
    await waitBlocked();await a.query('COMMIT');assert.equal((await submitting).attempt.status,'SUBMITTED');pending=undefined;await b.query('COMMIT')
    assert.deepEqual((await a.query('SELECT stage_id,stage_revision FROM client_test_attempt_completion_context WHERE attempt_id=$1',[draftStage.attempt.id])).rows[0],{stage_id:nextStage,stage_revision:2})
    await a.query('BEGIN');await b.query('BEGIN')
    const backInput={clientRequestId:randomUUID(),expectedStageRevision:2,targetStageId:stage}
    const back=await stageTransitionService(a).confirm(session,therapist,card,backInput)
    const duplicateBack=stageTransitionService(b).confirm(session,therapist,card,backInput);pending=duplicateBack;void duplicateBack.catch(()=>undefined)
    await waitBlocked();await a.query('COMMIT');assert.deepEqual((await duplicateBack).transition,back.transition);pending=undefined;await b.query('COMMIT')
    assert.equal((await a.query('SELECT count(*)::int n FROM client_card_stage_transitions WHERE card_id=$1',[card])).rows[0].n,2)
  }finally{
    await a.query('ROLLBACK');if(pending)await pending.catch(()=>undefined);await b.query('ROLLBACK')
    await a.query('RESET search_path');await b.query('RESET search_path')
    if(created){
      assert.match(name,/^attempt_race_[a-f0-9]{32}$/)
      const tables=(await a.query('SELECT tablename FROM pg_tables WHERE schemaname=$1',[name])).rows.map(r=>r.tablename)
      assert.ok(tables.every(t=>['users','psychologist_settings','auth_sessions','client_cards','protocol_stages','client_accounts','client_sessions','client_memberships','client_invitations','test_template_versions','client_test_assignments','client_test_attempts','client_test_occurrences','client_test_occurrence_decisions','client_test_results','client_test_result_releases','client_external_results','protocol_versions','client_card_stage_transitions','client_test_attempt_completion_context','client_stage_transition_confirmations','client_test_assignment_finishes','external_catalog_blocked_urls'].includes(t)))
      await a.query('DROP SCHEMA "'+name+'" CASCADE');assert.equal((await a.query('SELECT to_regnamespace($1) schema',[name])).rows[0].schema,null)
    }
    a.release();b.release()
  }
})
const occurrencePath=(assignment:string,membership=linked.membershipId)=>clientPath(membership)+'/'+assignment+'/occurrences'
const psychOccurrences=(assignment:string,card=linked.cardId)=>psychPath(card)+'/'+assignment+'/occurrences'
const requiredAnswers:()=>Answer[]=()=>[{questionId:qText,type:'TEXT',value:'Synthetic recurring response'},{questionId:qChoice,type:'SINGLE_CHOICE',value:0},{questionId:qNumber,type:'NUMBER',value:0}]
async function completeOccurrence(assignment:string,occurrenceId:string){
  const path=occurrencePath(assignment)+'/'+occurrenceId+'/attempt'
  const started=await req(path,{},client());assert.equal(started.status,201);const a=(await started.json()).attempt
  assert.equal(a.occurrenceId,occurrenceId);assert.equal(a.revision,1)
  const saved=await req(path,{expectedRevision:1,position:1,answers:requiredAnswers()},client(),'PATCH');assert.equal(saved.status,200)
  assert.equal((await saved.json()).attempt.revision,2)
  const submitted=await req(path+'/submit',{expectedRevision:2},client());assert.equal(submitted.status,200)
  const completion=(await submitted.json()).attempt;assert.equal(completion.status,'SUBMITTED');assert.deepEqual(completion.answers,[])
  const retry=await req(path+'/submit',{expectedRevision:2},client());assert.equal(retry.status,200);assert.deepEqual((await retry.json()).attempt,completion)
  return completion
}
test('calendar CONTINUE: missed nominal slot, one current, pinned occurrence scope and completed count',async()=>{
  const input=built(ownVersion.versionId,{...schedule,mode:'calendar',total:3,intervalDays:7,missedPolicy:'continue',firstDate:addCalendarDays(schedule.firstDate,-7),earlyOpeningDays:2})
  const response=await req(psychPath(),input,psych());assert.equal(response.status,201)
  const assigned=(await response.json()).assignment,assignment=assigned.id
  assert.equal(assigned.schedule.mode,'calendar');assert.equal(assigned.schedule.completed,0);assert.equal(assigned.schedule.nextPlannedDate,schedule.firstDate)
  const replay=await req(psychPath(),input,psych());assert.equal(replay.status,200);assert.equal((await replay.json()).assignment.id,assignment)
  await denied(await req(psychPath(),{...input,schedule:{...input.schedule,intervalDays:8}},psych()),409,'ASSIGNMENT_CONFLICT')
  await denied(await req(clientPath()+'/'+assignment,undefined,client()),404,'NOT_FOUND')
  await denied(await req(ac(assignment),{},client()),404,'NOT_FOUND')
  const all=(await (await req(psychOccurrences(assignment),undefined,psych())).json())
  assert.deepEqual(all.items.map((o:{status:string})=>o.status),['MISSED','AVAILABLE','NOT_YET_OPEN'])
  assert.equal(all.completed,0);assert.equal(all.total,3);assert.equal(all.nextOccurrenceId,all.items[1].id)
  const clientSeries=await (await req(occurrencePath(assignment),undefined,client())).json()
  assert.deepEqual(clientSeries,{items:[{id:all.items[1].id,status:'AVAILABLE',plannedDate:all.items[1].plannedDate,opensOn:all.items[1].opensOn,submittedAt:null,completedOn:null}],nextOccurrenceId:all.items[1].id})
  const clientAssignment=(await (await req(clientPath()+'?limit=50',undefined,client())).json()).items.find((a:{id:string})=>a.id===assignment)
  assert.doesNotMatch(JSON.stringify(clientAssignment.schedule),/missed|cancelled|total|slotNo|intervalDays|firstDate/i)
  await denied(await req(occurrencePath(assignment),undefined,client(foreignLinked)),404,'NOT_FOUND')
  await denied(await req(occurrencePath(assignment,second.membershipId),undefined,client()),404,'NOT_FOUND')
  await denied(await req(psychOccurrences(assignment),undefined,psych(other,otherToken)),404,'NOT_FOUND')
  await denied(await req(occurrencePath(assignment)+'/'+all.items[0].id+'/attempt',{},client()),404,'NOT_FOUND')
  await denied(await req(occurrencePath(assignment)+'/'+all.items[2].id,undefined,client()),404,'NOT_FOUND')
  const detail=await req(occurrencePath(assignment)+'/'+all.items[1].id,undefined,client());assert.equal(detail.status,200)
  const occurrence=(await detail.json()).occurrence;assert.equal(occurrence.content.title,'Synthetic V1');assert.equal(occurrence.content.questions[0].id,qText)
  const completed=await completeOccurrence(assignment,all.items[1].id)
  assert.ok(!('slotNo' in completed))
  const after=await (await req(occurrencePath(assignment),undefined,client())).json();assert.ok(!('completed' in after))
  assert.deepEqual(after.items.map((o:{status:string})=>o.status),['SUBMITTED','NOT_YET_OPEN'])
  assert.equal(after.items[0].completedOn,schedule.firstDate);assert.equal(after.items[0].submittedAt,completed.submittedAt);assert.equal(after.items[0].plannedDate,null)
  const submitted=await req(psychOccurrences(assignment)+'/'+all.items[1].id+'/attempt',undefined,psych());assert.equal(submitted.status,200)
  const read=(await submitted.json()).attempt;assert.equal(read.occurrenceId,all.items[1].id);assert.deepEqual(read.answers,requiredAnswers())
  assert.deepEqual(await (await req(psychOccurrences(assignment)+'/'+all.items[0].id+'/attempt',undefined,psych())).json(),{attempt:null})
  assert.equal((await db.query('SELECT count(*)::int n FROM client_test_attempts WHERE assignment_id=$1',[assignment])).rows[0].n,1)
})
test('after-completion generates only next date from actual submission and rejects unmaterialized slot',async()=>{
  const input=built(ownVersion.versionId,{...schedule,mode:'afterCompletion',total:3,intervalDays:7,firstDate:addCalendarDays(schedule.firstDate,-2)})
  const received=await req(psychPath(),input,psych());assert.equal(received.status,201);const assignment=(await received.json()).assignment.id
  const before=await (await req(occurrencePath(assignment),undefined,client())).json();assert.equal(before.items.length,1);assert.ok(!('total' in before))
  await denied(await req(occurrencePath(assignment)+'/'+randomUUID()+'/attempt',{},client()),404,'NOT_FOUND')
  await completeOccurrence(assignment,before.items[0].id)
  const after=await (await req(occurrencePath(assignment),undefined,client())).json()
  assert.equal(after.items.length,2);assert.ok(!('completed' in after));assert.equal(after.items[1].plannedDate,addCalendarDays(schedule.firstDate,7));assert.equal(after.items[1].status,'NOT_YET_OPEN')
  const home=(await (await req('/api/v1/psychologist/dashboard',undefined,psych())).json()).recentAssignments.find((a:{assignmentId:string})=>a.assignmentId===assignment)
  assert.equal(home.availability,'NOT_YET_OPEN');assert.equal(home.completed,1);assert.equal(home.total,3);assert.equal(home.nextPlannedDate,after.items[1].plannedDate)
  assert.notEqual(after.items[1].plannedDate,addCalendarDays(input.schedule.firstDate,7))
  assert.equal((await db.query('SELECT count(*)::int n FROM client_test_occurrences WHERE assignment_id=$1',[assignment])).rows[0].n,2)
  await denied(await req(occurrencePath(assignment)+'/'+after.items[1].id+'/attempt',{},client()),409,'ASSIGNMENT_NOT_OPEN')
})
test('overlapping early windows enable only earliest unresolved occurrence and end exactly at total',async()=>{
  const input=built(ownVersion.versionId,{...schedule,mode:'calendar',total:2,intervalDays:1,missedPolicy:'continue',firstDate:addCalendarDays(schedule.firstDate,1),earlyOpeningDays:2})
  const create=await req(psychPath(),input,psych());assert.equal(create.status,201);const assignment=(await create.json()).assignment.id
  const first=await (await req(occurrencePath(assignment),undefined,client())).json()
  assert.deepEqual(first.items.map((o:{status:string})=>o.status),['AVAILABLE_EARLY'])
  const ownerFirst=await (await req(psychOccurrences(assignment),undefined,psych())).json();assert.ok(ownerFirst.items[1].opensOn<=schedule.firstDate)
  await denied(await req(occurrencePath(assignment)+'/'+ownerFirst.items[1].id+'/attempt',{},client()),404,'NOT_FOUND')
  await completeOccurrence(assignment,first.items[0].id)
  const next=await (await req(occurrencePath(assignment),undefined,client())).json()
  assert.equal(next.nextOccurrenceId,ownerFirst.items[1].id);assert.equal(next.items[1].status,'AVAILABLE_EARLY')
  await completeOccurrence(assignment,ownerFirst.items[1].id)
  const ended=await (await req(occurrencePath(assignment),undefined,client())).json()
  assert.ok(!('completed' in ended));assert.equal(ended.nextOccurrenceId,null);assert.deepEqual(ended.items.map((o:{status:string})=>o.status),['SUBMITTED','SUBMITTED'])
  const rows=await (await req(psychPath(),undefined,psych())).json()
  assert.equal(rows.items.find((a:{id:string})=>a.id===assignment).schedule.availability,'COMPLETED')
  const home=(await (await req('/api/v1/psychologist/dashboard',undefined,psych())).json()).recentAssignments.find((a:{assignmentId:string})=>a.assignmentId===assignment)
  assert.equal(home.availability,'COMPLETED');assert.equal(home.completed,2);assert.equal(home.nextPlannedDate,null)
  assert.equal(assignmentCreate.safeParse({...input,source:external().source}).success,false)
  assert.equal(assignmentCreate.safeParse({...input,schedule:{...input.schedule,missedPolicy:'pause'}}).success,true)
})
const decisionPath=(assignment:string,occurrence:string)=>psychOccurrences(assignment)+'/'+occurrence+'/decision'
test('PAUSE isolates series, explicit cancel each actual miss and preserves fixed plan total',async()=>{
  const input=built(ownVersion.versionId,{...schedule,mode:'calendar',total:4,intervalDays:7,missedPolicy:'pause',firstDate:addCalendarDays(schedule.firstDate,-14)})
  const created=await req(psychPath(),input,psych());assert.equal(created.status,201)
  const assignment=(await created.json()).assignment.id
  const initial=await (await req(psychOccurrences(assignment),undefined,psych())).json()
  assert.deepEqual(initial.items.map((i:{status:string})=>i.status),['MISSED','MISSED','PAUSED','PAUSED'])
  assert.equal(initial.cancelled,0);assert.equal(initial.total,4);assert.equal(initial.nextOccurrenceId,initial.items[2].id)
  assert.equal(initial.items[0].transferWindow,null);assert.equal(initial.items[0].canCancel,true);assert.equal(initial.items[0].decisionRevision,0)
  const clientList=await (await req(occurrencePath(assignment),undefined,client())).json()
  assert.deepEqual(clientList,{items:[],nextOccurrenceId:null})
  const pausedHome=(await (await req('/api/v1/psychologist/dashboard',undefined,psych())).json()).recentAssignments.find((a:{assignmentId:string})=>a.assignmentId===assignment)
  assert.equal(pausedHome.availability,'PAUSED');assert.equal(pausedHome.completed,0);assert.equal(pausedHome.total,4)
  const due=occurrencePath(assignment)+'/'+initial.items[2].id
  await denied(await req(due,undefined,client()),404,'NOT_FOUND')
  await denied(await req(due+'/attempt',{},client()),404,'NOT_FOUND')
  await denied(await req(due+'/attempt/submit',{expectedRevision:1},client()),404,'NOT_FOUND')
  const cancel={kind:'CANCEL',clientRequestId:randomUUID(),expectedRevision:0}
  await denied(await req(decisionPath(assignment,initial.items[0].id),cancel,psych(other,otherToken)),404,'NOT_FOUND')
  await denied(await req(decisionPath(assignment,initial.items[0].id),cancel,{...psych(),'X-Expected-Psychologist-Id':other.id}),409,'SESSION_CHANGED')
  await denied(await req(decisionPath(assignment,initial.items[0].id),{...cancel,kind:'TRANSFER',plannedDate:schedule.firstDate},psych()),422,'OCCURRENCE_TRANSFER_INVALID')
  const first=await req(decisionPath(assignment,initial.items[0].id),cancel,psych());assert.equal(first.status,201)
  const result=await first.json();assert.equal(result.decision.kind,'CANCEL');assert.equal(result.series.cancelled,1);assert.equal(result.series.total,4);assert.equal(result.series.completed,0)
  assert.deepEqual(result.series.items.map((i:{status:string})=>i.status),['CANCELLED','MISSED','PAUSED','PAUSED'])
  const replay=await req(decisionPath(assignment,initial.items[0].id),cancel,psych());assert.equal(replay.status,200);assert.equal((await replay.json()).decision.id,result.decision.id)
  await denied(await req(decisionPath(assignment,initial.items[1].id),cancel,psych()),409,'OCCURRENCE_DECISION_CONFLICT')
  await denied(await req(due+'/attempt',{},client()),404,'NOT_FOUND')
  const second=await req(decisionPath(assignment,initial.items[1].id),{kind:'CANCEL',clientRequestId:randomUUID(),expectedRevision:0},psych())
  assert.equal(second.status,201);const released=(await second.json()).series
  assert.equal(released.cancelled,2);assert.equal(released.completed,0);assert.equal(released.total,4);assert.deepEqual(released.items.map((i:{status:string})=>i.status),['CANCELLED','CANCELLED','AVAILABLE','NOT_YET_OPEN'])
  const resumedHome=(await (await req('/api/v1/psychologist/dashboard',undefined,psych())).json()).recentAssignments.find((a:{assignmentId:string})=>a.assignmentId===assignment)
  assert.equal(resumedHome.availability,'AVAILABLE');assert.equal(resumedHome.completed,0);assert.equal(resumedHome.total,4)
  await denied(await req(occurrencePath(assignment)+'/'+initial.items[0].id+'/attempt',{},client()),404,'NOT_FOUND')
  const start=await req(due+'/attempt',{},client());assert.equal(start.status,201)
  assert.equal((await db.query('SELECT count(*)::int n FROM client_test_occurrence_decisions WHERE assignment_id=$1',[assignment])).rows[0].n,2)
})
test('conservative transfer only safe gap, same occurrence and nominal history, no unrelated date changes',async()=>{
  const input=built(ownVersion.versionId,{...schedule,mode:'calendar',total:3,intervalDays:7,missedPolicy:'continue',firstDate:addCalendarDays(schedule.firstDate,-7),earlyOpeningDays:2})
  const created=await req(psychPath(),input,psych());assert.equal(created.status,201);const assignment=(await created.json()).assignment.id
  const initial=await (await req(psychOccurrences(assignment),undefined,psych())).json()
  const target=initial.items[0],following=initial.items[1],future=initial.items[2]
  const transfer={kind:'TRANSFER',clientRequestId:randomUUID(),expectedRevision:0,plannedDate:addCalendarDays(schedule.firstDate,1)}
  await denied(await req(decisionPath(assignment,target.id),transfer,psych()),422,'OCCURRENCE_TRANSFER_INVALID')
  await completeOccurrence(assignment,following.id)
  const ready=await (await req(psychOccurrences(assignment),undefined,psych())).json()
  assert.deepEqual(ready.items[0].transferWindow,{earliestDate:addCalendarDays(schedule.firstDate,1),latestDate:addCalendarDays(schedule.firstDate,4)})
  await denied(await req(decisionPath(assignment,target.id),{...transfer,plannedDate:future.opensOn},psych()),422,'OCCURRENCE_TRANSFER_INVALID')
  await denied(await req(decisionPath(assignment,target.id),{...transfer,plannedDate:addCalendarDays(schedule.firstDate,-1)},psych()),422,'OCCURRENCE_TRANSFER_INVALID')
  const changed=await req(decisionPath(assignment,target.id),transfer,psych());assert.equal(changed.status,201)
  const result=await changed.json(),moved=result.series.items[0]
  assert.equal(moved.id,target.id);assert.equal(moved.slotNo,1);assert.equal(moved.nominalPlannedDate,target.nominalPlannedDate);assert.equal(moved.nominalOpensOn,target.nominalOpensOn)
  assert.equal(moved.plannedDate,transfer.plannedDate);assert.equal(moved.status,'AVAILABLE_EARLY');assert.equal(moved.decisionRevision,1);assert.equal(moved.decisions.length,1)
  assert.equal(result.decision.previousPlannedDate,target.plannedDate);assert.equal(result.decision.kind,'TRANSFER')
  assert.equal(result.series.nextOccurrenceId,target.id);assert.equal(result.series.completed,1)
  assert.equal(result.series.items[1].plannedDate,following.plannedDate);assert.equal(result.series.items[1].status,'SUBMITTED')
  assert.equal(result.series.items[2].plannedDate,future.plannedDate);assert.equal(result.series.items[2].opensOn,future.opensOn)
  const clientView=await (await req(occurrencePath(assignment),undefined,client())).json()
  const movedClient=clientView.items.find((i:{id:string})=>i.id===target.id);assert.equal(movedClient.plannedDate,transfer.plannedDate);assert.ok(!('nominalPlannedDate' in movedClient)&&!('slotNo' in movedClient)&&!('decisions' in movedClient))
  await completeOccurrence(assignment,target.id)
  const retry=await req(decisionPath(assignment,target.id),transfer,psych());assert.equal(retry.status,200);const replay=await retry.json()
  assert.equal(replay.decision.id,result.decision.id);assert.equal(replay.series.completed,2);assert.equal(replay.series.items[0].status,'SUBMITTED')
  await denied(await req(decisionPath(assignment,target.id),{kind:'CANCEL',clientRequestId:randomUUID(),expectedRevision:1},psych()),409,'OCCURRENCE_DECISION_CONFLICT')
  await db.query('SAVEPOINT immutable_decision')
  await assert.rejects(db.query('UPDATE client_test_occurrence_decisions SET kind=kind WHERE id=$1',[result.decision.id]))
  await db.query('ROLLBACK TO SAVEPOINT immutable_decision')
  assert.equal((await db.query('SELECT count(*)::int n FROM client_test_occurrence_decisions WHERE assignment_id=$1',[assignment])).rows[0].n,1)
})

test('numeric results are pinned, isolated by membership and occurrence, and released explicitly',async()=>{
  // Independent write budget from the earlier series tests. Keep production limits enabled.
  await new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve()))
  await startServer()
  const repo=testTemplateRepository(db),draft=await repo.createBlankDraft(owner)
  const optional=randomUUID(),sum=randomUUID(),partial=randomUUID(),choice=randomUUID()
  const scoringPlan={schemaVersion:1 as const,scales:[
    {id:sum,aggregation:'SUM' as const,terms:[{kind:'NUMBER' as const,questionId:qNumber,min:-5,max:5,reverse:false,coefficientMilli:1000}]},
    {id:partial,aggregation:'SUM' as const,terms:[{kind:'NUMBER' as const,questionId:optional,min:0,max:10,reverse:false,coefficientMilli:1000}]},
    {id:choice,aggregation:'SUM' as const,terms:[{kind:'SINGLE_CHOICE' as const,questionId:qChoice,pointsMilli:[-1500,1000],optionSnapshot:['A','B'],reverse:false,coefficientMilli:1000}]},
  ]}
  const saved=await repo.saveDraft(owner,draft.templateId,{expectedRevision:draft.revision,expectedBaseVersionId:null,title:'Numeric V1',author:'',instructions:'',scoringPlan,questions:[
    {id:qText,type:'TEXT',prompt:'Synthetic',required:true},
    {id:qChoice,type:'SINGLE_CHOICE',prompt:'Choice',required:true,options:['A','B']},
    {id:qNumber,type:'NUMBER',prompt:'Value',required:true,min:-5,max:5},
    {id:optional,type:'NUMBER',prompt:'Optional',required:false,min:0,max:10},
  ]})
  const v1=await repo.publishDraft(owner,draft.templateId,saved.revision,null)
  const input=(versionId:string,resultVisibility:string)=>({...built(versionId),source:{kind:'BUILT_IN',versionId,resultVisibility}})
  await denied(await req(psychPath(),input(v1.versionId,'FULL'),psych()),422,'VALIDATION_ERROR')
  await denied(await req(psychPath(),input(ownVersion.versionId,'SCORES_ONLY'),psych()),422,'VALIDATION_ERROR')
  await db.query('SAVEPOINT reject_full')
  await assert.rejects(db.query(`INSERT INTO client_test_assignments(id,card_id,owner_psychologist_id,client_request_id,protocol_version_id,stage_id,kind,test_version_id,result_visibility,first_date,time_zone,early_opening_days)
    SELECT $1,card_id,owner_psychologist_id,$2,protocol_version_id,stage_id,kind,$3,'FULL',first_date,time_zone,early_opening_days FROM client_test_assignments WHERE id=$4`,
    [randomUUID(),randomUUID(),v1.versionId,firstBuiltId]),{code:'23514'})
  await db.query('ROLLBACK TO SAVEPOINT reject_full')
  const read=async(path:string,headers:Record<string,string>)=>{
    const r=await req(path+'/result',undefined,headers);assert.equal(r.status,200);return r.json()
  }
  const legacy=(await assignmentService(db).create(owner.id,linked.cardId,built(ownVersion.versionId))).assignment.id
  assert.equal((await req(ac(legacy),{},client())).status,201)
  assert.equal((await patch({expectedRevision:1,position:0,answers:requiredAnswers()},linked,ac(legacy))).status,200)
  assert.equal((await req(ac(legacy)+'/submit',{expectedRevision:2},client())).status,200)
  assert.deepEqual(await read(ac(legacy),client()),{status:'UNSCORED'})
  assert.deepEqual(await read(ap(legacy),psych()),{status:'UNSCORED'})
  await denied(await req(ap(legacy)+'/result/release',{},psych()),404,'NOT_FOUND')
  assert.equal((await db.query('SELECT 1 FROM client_test_results')).rowCount,0)
  const direct=await req(psychPath(),input(v1.versionId,'SCORES_ONLY'),psych())
  assert.equal(direct.status,201)
  const single=(await direct.json()).assignment.id
  const assignment=(await assignmentService(db).create(owner.id,linked.cardId,built(v1.versionId,{...schedule,mode:'afterCompletion',intervalDays:1,total:2,earlyOpeningDays:1}))).assignment.id
  const next=await repo.startDraft(owner,draft.templateId,v1.versionId)
  const changed=await repo.saveDraft(owner,draft.templateId,{expectedRevision:next.revision,expectedBaseVersionId:v1.versionId,title:'V2',author:'',instructions:'',questions:[{id:randomUUID(),type:'TEXT',prompt:'Different',required:true}],scoringPlan:null})
  const v2=await repo.publishDraft(owner,draft.templateId,changed.revision,v1.versionId)
  const detail=await req(clientPath()+'/'+single,undefined,client())
  assert.equal(detail.status,200);assert.doesNotMatch(await detail.text(),/scoringPlan|pointsMilli|coefficientMilli|resultVisibility|optionSnapshot/)
  assert.equal((await req(ac(single),{},client())).status,201)
  await denied(await req(ac(single)+'/result',undefined,client()),404,'NOT_FOUND')
  await denied(await req(ap(single)+'/result',undefined,psych()),404,'NOT_FOUND')
  assert.equal((await patch({expectedRevision:1,position:0,answers:requiredAnswers()},linked,ac(single))).status,200)
  await denied(await req(ac(single)+'/submit',{expectedRevision:2,scales:[]},client()),422,'VALIDATION_ERROR')
  const submitted=await req(ac(single)+'/submit',{expectedRevision:2},client())
  assert.equal(submitted.status,200);assert.doesNotMatch(await submitted.text(),/SCORED|scales|pointsMilli|Synthetic recurring response/)
  const expected={status:'SCORED',scales:[
    {scaleId:sum,aggregation:'SUM',status:'COMPLETE',value:'0.00'},
    {scaleId:partial,aggregation:'SUM',status:'INCOMPLETE',value:null},
    {scaleId:choice,aggregation:'SUM',status:'COMPLETE',value:'-1.50'},
  ]}
  assert.deepEqual(await read(ac(single),client()),expected)
  assert.deepEqual(await read(ap(single),psych()),{...expected,released:false})
  await denied(await req(ap(single)+'/result/release',{},psych()),404,'NOT_FOUND')
  const slot=async(index:number)=>(await (await req(occurrencePath(assignment),undefined,client())).json()).items[index].id
  const clientHistory=clientRoot+'/'+linked.membershipId+'/results'
  const ownerHistory=root+'/'+linked.cardId+'/results'
  const trendPath=(base:string,versionId:string,scaleId:string,limit=200)=>base+'/trend?versionId='+versionId+'&scaleId='+scaleId+'&limit='+limit
  const history=async(path:string,headers:Record<string,string>)=>{
    const r=await req(path,undefined,headers);assert.equal(r.status,200);return r.json()
  }
  const beforeHistory=await history(clientHistory+'?page=1&limit=2',client())
  const beforeOwner=await history(ownerHistory+'?page=1&limit=2',psych())
  const beforeTrend=await history(trendPath(clientHistory,v1.versionId,sum,1),client())
  assert.equal(beforeTrend.total,1);assert.equal(beforeTrend.truncated,false)
  assert.equal(beforeTrend.items[0].value,'0.00')
  assert.equal(beforeTrend.items[0].status,'COMPLETE')
  const first=await slot(0)
  const receipt=await completeOccurrence(assignment,first)
  const sibling=await slot(1)
  await completeOccurrence(assignment,sibling)
  // Two later hidden submissions cannot alter the visible graph, total, cap or order.
  assert.deepEqual(await history(trendPath(clientHistory,v1.versionId,sum,1),client()),beforeTrend)
  const ownerTrend=await history(trendPath(ownerHistory,v1.versionId,sum),psych())
  assert.equal(ownerTrend.total,3);assert.equal(ownerTrend.items.length,3)
  assert.deepEqual(ownerTrend.test,{versionId:v1.versionId,templateId:v1.templateId,versionNumber:1,title:'Numeric V1'})
  assert.deepEqual(ownerTrend.scale,{scaleId:sum,aggregation:'SUM'})
  assert.ok(ownerTrend.items.every((p:{status:string;value:string})=>p.status==='COMPLETE'&&p.value==='0.00'))
  assert.deepEqual(ownerTrend.items.map((p:{attemptId:string})=>p.attemptId),(await db.query(
    "SELECT t.id FROM client_test_attempts t JOIN client_test_assignments a ON a.id=t.assignment_id WHERE t.test_version_id=$1 AND t.status='SUBMITTED' ORDER BY (t.submitted_at AT TIME ZONE a.time_zone)::date,t.submitted_at,t.id",[v1.versionId])).rows.map(row=>row.id))
  const partialTrend=await history(trendPath(clientHistory,v1.versionId,partial),client())
  assert.equal(partialTrend.total,1);assert.deepEqual(partialTrend.items.map((p:{status:string;value:null})=>[p.status,p.value]),[['INCOMPLETE',null]])
  assert.equal((await history(trendPath(clientHistory,v1.versionId,choice),client())).items[0].value,'-1.50')
  await denied(await req(trendPath(clientHistory,v2.versionId,sum),undefined,client()),404,'NOT_FOUND')
  await denied(await req(trendPath(clientHistory,v1.versionId,randomUUID()),undefined,client()),404,'NOT_FOUND')
  await denied(await req(trendPath(clientHistory,v1.versionId,sum),undefined,client(foreignLinked)),404,'NOT_FOUND')
  await denied(await req(trendPath(clientHistory,v1.versionId,sum),undefined,{...client(),'X-Expected-Client-Id':foreignLinked.clientId}),409,'SESSION_CHANGED')
  await denied(await req(trendPath(ownerHistory,v1.versionId,sum),undefined,psych(other,otherToken)),404,'NOT_FOUND')
  await denied(await req(trendPath(ownerHistory,v1.versionId,sum),undefined,{Cookie:'pf_admin_session='+adminToken,'X-Expected-Psychologist-Id':owner.id}),401,'UNAUTHENTICATED')
  await denied(await req(trendPath(clientRoot+'/'+second.membershipId+'/results',v1.versionId,sum),undefined,client()),404,'NOT_FOUND')
  for(const query of ['','?versionId=x&scaleId='+sum,'?versionId='+v1.versionId+'&scaleId='+sum+'&limit=201','?versionId='+v1.versionId+'&scaleId='+sum+'&limit=0','?versionId='+v1.versionId+'&scaleId='+sum+'&limit=1&limit=2','?versionId='+v1.versionId+'&scaleId='+sum+'&page=1'])
    await denied(await req(clientHistory+'/trend'+query,undefined,client()),422,'VALIDATION_ERROR')
  assert.doesNotMatch(JSON.stringify(ownerTrend),/scoringPlan|pointsMilli|coefficientMilli|optionSnapshot|answers|missingQuestionIds/)
  assert.deepEqual(await history(clientHistory+'?page=1&limit=2',client()),beforeHistory)
  assert.equal((await history(ownerHistory+'?page=10000&limit=2',psych())).total,beforeOwner.total+2)
  const allOwner=await history(ownerHistory+'?limit=50',psych()),allClient=await history(clientHistory+'?limit=50',client())
  assert.equal(allOwner.items.filter((row:{assignmentId:string})=>row.assignmentId===assignment).length,2)
  assert.equal(allClient.items.filter((row:{assignmentId:string})=>row.assignmentId===assignment).length,0)
  const scoreRow=allOwner.items.find((row:{assignmentId:string})=>row.assignmentId===single)
  assert.deepEqual(scoreRow.result,{status:'SCORED',scales:expected.scales,visibility:'SCORES_ONLY',released:false})
  assert.deepEqual(scoreRow.test,{versionId:v1.versionId,templateId:v1.templateId,versionNumber:1,title:'Numeric V1'})
  assert.match(scoreRow.occurrenceId,/^[a-f0-9-]{36}$/)
  assert.equal(scoreRow.slotNo,1);assert.equal(scoreRow.mode,'single')
  const pinned=(await db.query('SELECT to_char((t.submitted_at AT TIME ZONE a.time_zone)::date,\'YYYY-MM-DD\') AS date,p.id protocol,s.id stage FROM client_test_attempts t JOIN client_test_assignments a ON a.id=t.assignment_id JOIN protocol_versions p ON p.id=t.protocol_version_id JOIN protocol_stages s ON s.id=t.stage_id WHERE t.id=$1',[scoreRow.attemptId])).rows[0]
  assert.equal(scoreRow.date,pinned.date);assert.equal(scoreRow.protocol.versionId,pinned.protocol);assert.equal(scoreRow.stage.id,pinned.stage)
  const clientScore=allClient.items.find((row:{attemptId:string})=>row.attemptId===scoreRow.attemptId)
  assert.deepEqual(clientScore.result,expected);assert.ok(!('slotNo' in clientScore))
  const legacyHistory=allClient.items.find((row:{assignmentId:string})=>row.assignmentId===legacy)
  assert.deepEqual(legacyHistory.result,{status:'UNSCORED'})
  assert.ok(!allClient.items.some((row:{assignmentId:string})=>[firstExternalId,futureId].includes(row.assignmentId)))
  assert.doesNotMatch(JSON.stringify(allOwner),/scoringPlan|pointsMilli|coefficientMilli|optionSnapshot|answers|missingQuestionIds/)
  assert.doesNotMatch(JSON.stringify(allClient),/scoringPlan|pointsMilli|coefficientMilli|optionSnapshot|answers|visibility|released/)
  await denied(await req(ownerHistory,undefined,psych(other,otherToken)),404,'NOT_FOUND')
  await denied(await req(ownerHistory,undefined,{Cookie:'pf_admin_session='+adminToken,'X-Expected-Psychologist-Id':owner.id}),401,'UNAUTHENTICATED')
  await denied(await req(clientHistory,undefined,client(foreignLinked)),404,'NOT_FOUND')
  await denied(await req(clientHistory,undefined,{...client(),'X-Expected-Client-Id':foreignLinked.clientId}),409,'SESSION_CHANGED')
  const otherMembership=await history(clientRoot+'/'+second.membershipId+'/results',client())
  assert.ok(!otherMembership.items.some((r:{assignmentId:string})=>r.assignmentId===assignment))
  for(const query of ['?limit=51','?page=0','?page=1&page=2','?cardId='+foreignLinked.cardId])await denied(await req(clientHistory+query,undefined,client()),422,'VALIDATION_ERROR')
  const cp=(id:string,membership=linked.membershipId)=>occurrencePath(assignment,membership)+'/'+id+'/attempt'
  const pp=psychOccurrences(assignment)+'/'+first+'/attempt',release=pp+'/result/release'
  assert.deepEqual(await read(cp(first),client()),{status:'AWAITING_REVIEW'})
  assert.deepEqual(await read(pp,psych()),{...expected,released:false})
  await denied(await req(cp(first,second.membershipId)+'/result',undefined,client()),404,'NOT_FOUND')
  await denied(await req(cp(first)+'/result',undefined,client(foreignLinked)),404,'NOT_FOUND')
  await denied(await req(cp(first)+'/result',undefined,{...client(),'X-Expected-Client-Id':foreignLinked.clientId}),409,'SESSION_CHANGED')
  await denied(await req(ac(assignment)+'/result',undefined,client()),404,'NOT_FOUND')
  await denied(await req(pp+'/result',undefined,psych(other,otherToken)),404,'NOT_FOUND')
  const asAdmin={Cookie:'pf_admin_session='+adminToken,'X-Expected-Psychologist-Id':owner.id}
  const me=await fetch(url+'/api/v1/admin/auth/me',{headers:asAdmin})
  ids.add(me.headers.get('X-Request-Id')!)
  assert.equal(me.status,200)
  await denied(await req(pp+'/result',undefined,asAdmin),401,'UNAUTHENTICATED')
  await denied(await req(release,{},asAdmin),401,'UNAUTHENTICATED')
  await denied(await req(release,{},psych(other,otherToken)),404,'NOT_FOUND')
  await denied(await req(release,{},psych(other,ownerToken)),409,'SESSION_CHANGED')
  await denied(await req(release,{},client()),401,'UNAUTHENTICATED')
  await denied(await req(release,{released:true},psych()),422,'VALIDATION_ERROR')
  await denied(await req(release,undefined,psych(),'POST'),422,'VALIDATION_ERROR')
  const bom=await fetch(url+release,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...psych()},body:'\uFEFF'})
  ids.add(bom.headers.get('X-Request-Id')!)
  await denied(bom,422,'VALIDATION_ERROR')
  const truncated=await fetch(url+release,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json; charset=utf-16le',...psych()},body:'{'})
  ids.add(truncated.headers.get('X-Request-Id')!)
  await denied(truncated,422,'VALIDATION_ERROR')
  await denied(await req(release,{},{...psych(),Origin:'https://foreign.invalid'}),403,'ORIGIN_FORBIDDEN')
  assert.deepEqual(await read(cp(first),client()),{status:'AWAITING_REVIEW'})
  for(let i=0;i<2;i++){
    const r=await req(release,{},psych());assert.equal(r.status,200);assert.deepEqual(await r.json(),{released:true})
  }
  assert.deepEqual(await read(cp(first),client()),expected)
  assert.deepEqual(await read(pp,psych()),{...expected,released:true})
  assert.deepEqual(await read(cp(sibling),client()),{status:'AWAITING_REVIEW'})
  const releasedTrend=await history(trendPath(clientHistory,v1.versionId,sum),client())
  assert.equal(releasedTrend.total,2);assert.equal(releasedTrend.truncated,false)
  assert.ok(releasedTrend.items.some((p:{attemptId:string})=>p.attemptId===receipt.id))
  const clipped=await history(trendPath(clientHistory,v1.versionId,sum,1),client())
  assert.equal(clipped.total,2);assert.equal(clipped.truncated,true)
  assert.equal(clipped.items[0].attemptId,releasedTrend.items.at(-1).attemptId)
  const releasedHistory=await history(clientHistory+'?limit=50',client())
  assert.equal(releasedHistory.total,allClient.total+1)
  const releasedRows=releasedHistory.items.filter((row:{assignmentId:string})=>row.assignmentId===assignment)
  assert.equal(releasedRows.length,1);assert.equal(releasedRows[0].occurrenceId,first);assert.deepEqual(releasedRows[0].result,expected)
  assert.equal((await history(clientHistory+'?page=10000&limit=2',client())).total,releasedHistory.total)
  // Pick a valid zone whose actual civil date differs from UTC right now.
  const boundary=(await db.query(`SELECT zone,to_char((clock_timestamp() AT TIME ZONE zone)::date,'YYYY-MM-DD') date,
    to_char((clock_timestamp() AT TIME ZONE 'UTC')::date,'YYYY-MM-DD') utc
    FROM (VALUES ('Pacific/Kiritimati'),('Pacific/Pago_Pago')) zones(zone)
    WHERE (clock_timestamp() AT TIME ZONE zone)::date<>(clock_timestamp() AT TIME ZONE 'UTC')::date LIMIT 1`)).rows[0]
  assert.ok(boundary)
  const zoned=(await assignmentService(db).create(owner.id,linked.cardId,built(ownVersion.versionId,{mode:'single',total:1,firstDate:boundary.date,timeZone:boundary.zone,earlyOpeningDays:0}))).assignment.id
  assert.equal((await req(ac(zoned),{},client())).status,201)
  assert.equal((await patch({expectedRevision:1,position:0,answers:requiredAnswers()},linked,ac(zoned))).status,200)
  assert.equal((await req(ac(zoned)+'/submit',{expectedRevision:2},client())).status,200)
  const zonedRow=(await history(clientHistory+'?limit=50',client())).items.find((row:{assignmentId:string})=>row.assignmentId===zoned)
  assert.equal(zonedRow.date,boundary.date);assert.notEqual(zonedRow.date,zonedRow.submittedAt.slice(0,10))
  assert.deepEqual(zonedRow.result,{status:'UNSCORED'})
  // A new version may legally retain a scale UUID and title. Never merge versions.
  const newDraft=await repo.startDraft(owner,draft.templateId,v2.versionId)
  const newSaved=await repo.saveDraft(owner,draft.templateId,{expectedRevision:newDraft.revision,expectedBaseVersionId:v2.versionId,title:'Numeric V1',author:'',instructions:'',questions:saved.questions,scoringPlan})
  const v3=await repo.publishDraft(owner,draft.templateId,newSaved.revision,v2.versionId)
  const hiddenVersion=(await assignmentService(db).create(owner.id,linked.cardId,built(v3.versionId))).assignment.id
  assert.equal((await req(ac(hiddenVersion),{},client())).status,201)
  await denied(await req(trendPath(ownerHistory,v3.versionId,sum),undefined,psych()),404,'NOT_FOUND')
  assert.equal((await patch({expectedRevision:1,position:0,answers:requiredAnswers()},linked,ac(hiddenVersion))).status,200)
  assert.equal((await req(ac(hiddenVersion)+'/submit',{expectedRevision:2},client())).status,200)
  await denied(await req(trendPath(clientHistory,v3.versionId,sum),undefined,client()),404,'NOT_FOUND')
  assert.deepEqual(await history(trendPath(clientHistory,v1.versionId,sum),client()),releasedTrend)
  assert.equal((await history(trendPath(ownerHistory,v3.versionId,sum),psych())).total,1)
  assert.equal((await req(ap(hiddenVersion)+'/result/release',{},psych())).status,200)
  const newTrend=await history(trendPath(clientHistory,v3.versionId,sum),client())
  assert.equal(newTrend.total,1);assert.equal(newTrend.test.versionId,v3.versionId)
  assert.equal(newTrend.test.title,releasedTrend.test.title);assert.equal(newTrend.scale.scaleId,releasedTrend.scale.scaleId)
  assert.deepEqual(await history(trendPath(clientHistory,v1.versionId,sum),client()),releasedTrend)
  for(const table of ['client_test_results','client_test_result_releases']){
    await db.query('SAVEPOINT immutable_result')
    await assert.rejects(db.query('UPDATE '+table+' SET attempt_id=attempt_id WHERE attempt_id=$1',[receipt.id]),{code:'23514'})
    await db.query('ROLLBACK TO SAVEPOINT immutable_result')
  }

  // Historical selector must include prior immutable versions, not merely latest.
  const oldProtocol=await protocolRepository(db).getAccessibleVersion(owner,scoreRow.protocol.versionId)
  assert.ok(oldProtocol)
  const nextProtocol=await protocolRepository(db).publishNextVersion(owner,oldProtocol.templateId,{title:oldProtocol.title,stageTitles:['Synthetic revised stage']},oldProtocol.versionId)
  const foreignDraft=await repo.createBlankDraft(other)
  const foreignSaved=await repo.saveDraft(other,foreignDraft.templateId,{expectedRevision:foreignDraft.revision,expectedBaseVersionId:null,title:'Numeric V1',author:'',instructions:'',questions:saved.questions,scoringPlan})
  const foreignScored=await repo.publishDraft(other,foreignDraft.templateId,foreignSaved.revision,null)
  const testVersionsPath=ownerHistory+'/history/test-versions',protocolVersionsPath=ownerHistory+'/history/protocol-versions'
  const testVersions=await history(testVersionsPath+'?limit=50',psych())
  const sameMethod=testVersions.items.filter((item:{templateId:string})=>item.templateId===v1.templateId)
  assert.deepEqual(sameMethod.map((item:{versionId:string})=>item.versionId),[v3.versionId,v1.versionId])
  assert.ok(!testVersions.items.some((item:{versionId:string})=>item.versionId===foreignScored.versionId||item.versionId===v2.versionId))
  assert.ok(testVersions.items.every((item:Record<string,unknown>)=>Object.keys(item).sort().join(',')==='templateId,title,versionId,versionNumber'))
  assert.deepEqual((await history(testVersionsPath+'?page=1&limit=1',psych())).items,testVersions.items.slice(0,1))
  assert.deepEqual((await history(testVersionsPath+'?page=2&limit=1',psych())).items,testVersions.items.slice(1,2))
  assert.equal((await history(testVersionsPath+'?page=10000&limit=1',psych())).total,testVersions.total)
  const protocolVersions=await history(protocolVersionsPath+'?limit=50',psych())
  assert.deepEqual(protocolVersions.items.filter((item:{templateId:string})=>item.templateId===oldProtocol.templateId).map((item:{versionId:string})=>item.versionId),[nextProtocol.versionId,oldProtocol.versionId])
  assert.ok(protocolVersions.items.every((item:Record<string,unknown>)=>Object.keys(item).sort().join(',')==='templateId,title,versionId,versionNumber'))
  await denied(await req(testVersionsPath,undefined,psych(other,otherToken)),404,'NOT_FOUND')
  await denied(await req(protocolVersionsPath,undefined,psych(other,otherToken)),404,'NOT_FOUND')
  await denied(await req(testVersionsPath,undefined,client()),401,'UNAUTHENTICATED')
  await denied(await req(testVersionsPath,undefined,{Cookie:'pf_admin_session='+adminToken,'X-Expected-Psychologist-Id':owner.id}),401,'UNAUTHENTICATED')
  await denied(await req(testVersionsPath,undefined,{...psych(),'X-Expected-Psychologist-Id':other.id}),409,'SESSION_CHANGED')
  for(const suffix of ['?page=0','?limit=51','?page=1&page=2','?owner='+other.id])await denied(await req(testVersionsPath+suffix,undefined,psych()),422,'VALIDATION_ERROR')
  // Historical manual entries use exact author-derived ranges, no synthetic attempts.
  const fieldsPath=ownerHistory+'/history/fields?versionId='+v1.versionId
  const fields=await history(fieldsPath,psych())
  assert.deepEqual(fields.scales,[
    {scaleId:sum,aggregation:'SUM',min:'-5.00',max:'5.00'},
    {scaleId:partial,aggregation:'SUM',min:'0.00',max:'10.00'},
    {scaleId:choice,aggregation:'SUM',min:'-1.50',max:'1.00'}])
  await denied(await req(fieldsPath,undefined,psych(other,otherToken)),404,'NOT_FOUND')
  await denied(await req(ownerHistory+'/history/fields?versionId='+ownVersion.versionId,undefined,psych()),404,'NOT_FOUND')
  await denied(await req(fieldsPath+'&versionId='+v1.versionId,undefined,psych()),422,'VALIDATION_ERROR')
  const historical={clientRequestId:randomUUID(),testVersionId:v1.versionId,protocolVersionId:scoreRow.protocol.versionId,stageId:scoreRow.stage.id,
    date:'2020-01-02',timeZone:'UTC',visibility:'OWNER_ONLY',scales:[{scaleId:sum,value:'0.00'},{scaleId:partial,value:null},{scaleId:choice,value:'-1.50'}]}
  const historicalPath=ownerHistory+'/history'
  const domainCounts=async()=> (await db.query("SELECT (SELECT count(*)::int FROM client_test_assignments) assignments,(SELECT count(*)::int FROM client_test_occurrences) occurrences,(SELECT count(*)::int FROM client_test_attempts) attempts")).rows[0]
  const beforeManualCounts=await domainCounts(),beforeManualClient=await history(clientHistory+'?limit=50',client())
  const beforeManualTrend=await history(trendPath(clientHistory,v1.versionId,sum),client())
  await denied(await req(historicalPath,historical,psych(other,otherToken)),404,'NOT_FOUND')
  await denied(await req(historicalPath,historical,{Cookie:'pf_admin_session='+adminToken,'X-Expected-Psychologist-Id':owner.id}),401,'UNAUTHENTICATED')
  await denied(await req(historicalPath,historical,client()),401,'UNAUTHENTICATED')
  await denied(await req(historicalPath,{...historical,stageId:randomUUID()},psych()),404,'NOT_FOUND')
  await denied(await req(historicalPath,{...historical,date:'9999-12-31'},psych()),422,'VALIDATION_ERROR')
  await denied(await req(historicalPath,{...historical,date:'2020-02-30'},psych()),422,'VALIDATION_ERROR')
  await denied(await req(historicalPath,{...historical,timeZone:'Moon/Base'},psych()),422,'VALIDATION_ERROR')
  await denied(await req(historicalPath,{...historical,scales:[{scaleId:sum,value:'0.00'}]},psych()),422,'VALIDATION_ERROR')
  await denied(await req(historicalPath,{...historical,scales:historical.scales.map(s=>s.scaleId===sum?{...s,value:'5.01'}:s)},psych()),422,'VALIDATION_ERROR')
  const createdHistory=await req(historicalPath,historical,psych());assert.equal(createdHistory.status,201)
  const manual=(await createdHistory.json()).record
  assert.equal(manual.source,'MANUAL_HISTORY');assert.equal(manual.date,'2020-01-02')
  assert.equal(manual.result.visibility,'OWNER_ONLY');assert.equal(manual.result.released,false)
  assert.deepEqual(manual.result.scales,expected.scales)
  assert.ok(!('attemptId' in manual)&&!('assignmentId' in manual)&&!('submittedAt' in manual)&&!('mode' in manual))
  const replayHistory=await req(historicalPath,{...historical,scales:[...historical.scales].reverse()},psych())
  assert.equal(replayHistory.status,200);assert.deepEqual((await replayHistory.json()).record,manual)
  await denied(await req(historicalPath,{...historical,date:'2020-01-03'},psych()),409,'HISTORY_CONFLICT')
  await denied(await req(historicalPath,{...historical,scales:historical.scales.map(s=>s.scaleId===sum?{...s,value:'1.00'}:s)},psych()),409,'HISTORY_CONFLICT')
  assert.deepEqual(await domainCounts(),beforeManualCounts)
  assert.deepEqual(await history(clientHistory+'?limit=50',client()),beforeManualClient)
  assert.deepEqual(await history(trendPath(clientHistory,v1.versionId,sum),client()),beforeManualTrend)
  const manualOwnerTrend=await history(trendPath(ownerHistory,v1.versionId,sum),psych())
  assert.equal(manualOwnerTrend.items[0].source,'MANUAL_HISTORY');assert.equal(manualOwnerTrend.items[0].recordId,manual.recordId)
  assert.equal(manualOwnerTrend.items[0].date,'2020-01-02');assert.ok(!('attemptId' in manualOwnerTrend.items[0]))
  const manualRelease=historicalPath+'/'+manual.recordId+'/release'
  await denied(await req(manualRelease,{},psych(other,otherToken)),404,'NOT_FOUND')
  await denied(await req(manualRelease,{},client()),401,'UNAUTHENTICATED')
  await denied(await req(manualRelease,undefined,psych(),'POST'),422,'VALIDATION_ERROR')
  const manualBom=await fetch(url+manualRelease,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...psych()},body:'\uFEFF'})
  ids.add(manualBom.headers.get('X-Request-Id')!);await denied(manualBom,422,'VALIDATION_ERROR')
  const manualUtf16=await fetch(url+manualRelease,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json; charset=utf-16le',...psych()},body:'{'})
  ids.add(manualUtf16.headers.get('X-Request-Id')!);await denied(manualUtf16,422,'VALIDATION_ERROR')
  assert.deepEqual(await history(clientHistory+'?limit=50',client()),beforeManualClient)
  for(let i=0;i<2;i++){const r=await req(manualRelease,{},psych());assert.equal(r.status,200);assert.deepEqual(await r.json(),{released:true})}
  const afterManualClient=await history(clientHistory+'?limit=50',client())
  assert.equal(afterManualClient.total,beforeManualClient.total+1)
  const manualClient=afterManualClient.items.find((row:{recordId:string})=>row.recordId===manual.recordId)
  assert.deepEqual(manualClient.result,expected)
  const mixed=await history(trendPath(clientHistory,v1.versionId,sum),client())
  assert.equal(mixed.total,beforeManualTrend.total+1);assert.equal(mixed.items[0].recordId,manual.recordId)
  assert.deepEqual(await domainCounts(),beforeManualCounts)
  const visibleHistory=await req(historicalPath,{...historical,clientRequestId:randomUUID(),visibility:'CLIENT_VISIBLE'},psych());assert.equal(visibleHistory.status,201)
  const visibleManual=(await visibleHistory.json()).record
  await denied(await req(historicalPath+'/'+visibleManual.recordId+'/release',{},psych()),404,'NOT_FOUND')
  assert.equal((await history(clientHistory+'?limit=50',client())).total,beforeManualClient.total+2)
  assert.deepEqual(await domainCounts(),beforeManualCounts)
  // Structural DB shape accepted, but the stored scoring bounds are inconsistent.
  const invalid=randomUUID()
  await db.query(`INSERT INTO test_template_versions(id,template_id,version_number,title,questions,kind,scoring_plan)
    SELECT $1,template_id,99,title,questions,kind,jsonb_set(jsonb_set(scoring_plan,'{templateVersionId}',to_jsonb($1::uuid)),'{scales,0,terms,0,max}','6')
    FROM test_template_versions WHERE id=$2`,[invalid,v1.versionId])
  const broken=(await assignmentService(db).create(owner.id,linked.cardId,built(invalid,{...schedule,mode:'afterCompletion',intervalDays:1,total:2,earlyOpeningDays:1}))).assignment.id
  const before=await (await req(occurrencePath(broken),undefined,client())).json()
  const path=occurrencePath(broken)+'/'+before.items[0].id+'/attempt'
  assert.equal((await req(path,{},client())).status,201)
  assert.equal((await patch({expectedRevision:1,position:0,answers:requiredAnswers()},linked,path)).status,200)
  await denied(await req(path+'/submit',{expectedRevision:2},client()),404,'NOT_FOUND')
  assert.deepEqual(await (await req(occurrencePath(broken),undefined,client())).json(),before)
  assert.deepEqual((await db.query('SELECT status,revision FROM client_test_attempts WHERE assignment_id=$1',[broken])).rows,[{status:'DRAFT',revision:2}])
  assert.equal((await db.query('SELECT 1 FROM client_test_results WHERE assignment_id=$1',[broken])).rowCount,0)
})

test('configured external method versions, manual result completion and correction stay scoped and source-aware',async()=>{
  await new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve()))
  await startServer()
  const methods='/api/v1/psychologist/external-methods'
  const methodInput={clientRequestId:randomUUID(),title:'Synthetic external method',fields:[{label:'Quantity',min:'-10.00',max:'10.00'},{label:'Optional',min:'0.00',max:'100.00'}]}
  await denied(await req(methods,undefined,client()),401,'UNAUTHENTICATED')
  await denied(await req(methods,{...methodInput,fields:[{label:'X',min:'2.00',max:'1.00'}]},psych()),422,'VALIDATION_ERROR')
  await denied(await req(methods,{...methodInput,fields:[{label:'X',min:'0.00',max:'1.00'},{label:' x ',min:'0.00',max:'2.00'}]},psych()),422,'VALIDATION_ERROR')
  const created=await req(methods,methodInput,psych());assert.equal(created.status,201)
  const method=(await created.json()).method
  assert.equal(method.versionNumber,1);assert.equal(method.fields.length,2)
  const methodTwo=await req(methods+'/'+method.methodId+'/versions',{title:'Synthetic updated method',fields:methodInput.fields,expectedVersionId:method.versionId},psych())
  assert.equal(methodTwo.status,201);const v2=(await methodTwo.json()).method;assert.equal(v2.versionNumber,2)
  assert.notEqual(v2.fields[0].id,method.fields[0].id)
  const methodReplay=await req(methods,methodInput,psych());assert.equal(methodReplay.status,200);assert.deepEqual((await methodReplay.json()).method,method)
  await denied(await req(methods,{...methodInput,title:'Different'},psych()),409,'VERSION_CONFLICT')
  for(const bad of ['garbage','1.2.3','1e3'])await denied(await req(methods,{...methodInput,fields:[{label:'Bad',min:bad,max:'1.00'}]},psych()),422,'VALIDATION_ERROR')
  await denied(await req(methods+'/'+method.methodId+'/versions',{title:methodInput.title,fields:methodInput.fields,expectedVersionId:method.versionId},psych()),409,'VERSION_CONFLICT')
  await denied(await req(methods+'/versions/'+method.versionId,undefined,psych(other,otherToken)),404,'NOT_FOUND')
  assert.deepEqual((await (await req(methods+'/versions/'+method.versionId,undefined,psych())).json()).method,method)
  const listed=await (await req(methods+'?limit=1',undefined,psych())).json();assert.equal(listed.total,1);assert.deepEqual(listed.items,[v2])
  const foreignMethod=(await (await req(methods,methodInput,psych(other,otherToken))).json()).method
  const assignedInput=(versionId:string,custom:AssignmentInput['schedule']=schedule)=>({...external(),schedule:custom,source:{...external().source,methodVersionId:versionId}})
  await denied(await req(psychPath(),assignedInput(foreignMethod.versionId),psych()),404,'NOT_FOUND')
  const ass=await req(psychPath(),assignedInput(method.versionId),psych());assert.equal(ass.status,201)
  const assignment=(await ass.json()).assignment
  assert.equal(assignment.source.methodVersionId,method.versionId);assert.equal(assignment.source.externalCompleted,false)
  const cp=clientPath()+'/'+assignment.id+'/external-result',pp=psychPath()+'/'+assignment.id+'/external-result'
  const get=async(path:string,headers:Record<string,string>)=>{const r=await req(path,undefined,headers);assert.equal(r.status,200);return r.json()}
  assert.deepEqual(await get(cp,client()),{method,record:null,canEdit:false})
  await denied(await req(clientPath()+'/'+firstExternalId+'/external-result',undefined,client()),404,'NOT_FOUND')
  await denied(await req(cp,undefined,client(foreignLinked)),404,'NOT_FOUND')
  await denied(await req(cp,undefined,{...client(),'X-Expected-Client-Id':foreignLinked.clientId}),409,'SESSION_CHANGED')
  await denied(await req(pp,undefined,psych(other,otherToken)),404,'NOT_FOUND')
  await denied(await req(clientPath(second.membershipId)+'/'+assignment.id+'/external-result',undefined,client()),404,'NOT_FOUND')
  const future=(await (await req(psychPath(),assignedInput(method.versionId,{...schedule,firstDate:addCalendarDays(schedule.firstDate,1)}),psych())).json()).assignment
  await denied(await req(clientPath()+'/'+future.id+'/external-result',undefined,client()),409,'ASSIGNMENT_NOT_OPEN')
  const values=[{fieldId:method.fields[0].id,value:'0.00'},{fieldId:method.fields[1].id,value:null}]
  const input={clientRequestId:randomUUID(),date:schedule.firstDate,values}
  const counts=async()=> (await db.query("SELECT (SELECT count(*)::int FROM client_test_attempts) attempts,(SELECT count(*)::int FROM client_test_occurrences) occurrences")).rows[0]
  const prior=await counts()
  await denied(await req(cp,{...input,date:addCalendarDays(schedule.firstDate,1)},client()),422,'VALIDATION_ERROR')
  await denied(await req(cp,{...input,values:[{fieldId:method.fields[0].id,value:'10.01'},values[1]]},client()),422,'VALIDATION_ERROR')
  const result=await req(cp,input,client());assert.equal(result.status,201);const record=(await result.json()).record
  assert.equal(record.authorRole,'CLIENT');assert.equal(record.revision,1);assert.deepEqual(record.values,[{...values[0],label:'Quantity'},{...values[1],label:'Optional'}])
  assert.equal((await get(cp,client())).canEdit,true);assert.equal((await get(pp,psych())).canEdit,true)
  assert.deepEqual((await req(cp,{...input,values:[...values].reverse()},client())).status,200)
  await denied(await req(pp,input,psych()),409,'EXTERNAL_RESULT_CONFLICT')
  await denied(await req(cp,{...input,clientRequestId:randomUUID()},client()),409,'EXTERNAL_RESULT_CONFLICT')
  const detail=await get(clientPath()+'/'+assignment.id,client());assert.equal(detail.assignment.source.externalCompleted,true);assert.equal(detail.assignment.schedule.availability,'CLOSED');assert.equal(detail.assignment.schedule.submittedAt,null)
  assert.equal((await db.query('SELECT count(*)::int n FROM client_external_results WHERE assignment_id=$1',[assignment.id])).rows[0].n,1)
  assert.deepEqual(await counts(),prior)
  const change={clientRequestId:randomUUID(),expectedRevision:1,values:[{...values[0],value:'2.50'},values[1]]}
  const changed=await req(pp,change,psych(),'PATCH');assert.equal(changed.status,200);const current=(await changed.json()).record
  assert.equal(current.revision,2);assert.equal(current.authorRole,'CLIENT');assert.equal(current.date,record.date);assert.equal(current.enteredAt,record.enteredAt)
  const correctionReplay=await req(pp,change,psych(),'PATCH');assert.equal(correctionReplay.status,200)
  await denied(await req(cp,{...change,clientRequestId:randomUUID()},client(),'PATCH'),409,'EXTERNAL_RESULT_CONFLICT')
  const third=await req(cp,{...change,clientRequestId:randomUUID(),expectedRevision:2,values:[{...values[0],value:'-3.00'},values[1]]},client(),'PATCH')
  assert.equal(third.status,200);assert.equal((await third.json()).record.revision,3)
  const oldReplay=await req(cp,input,client());assert.equal(oldReplay.status,200);assert.equal((await oldReplay.json()).record.revision,3)
  const audit=(await db.query('SELECT revision,actor_role,previous_values,values_snapshot FROM client_external_result_corrections WHERE record_id=$1 ORDER BY revision',[record.recordId])).rows
  assert.deepEqual(audit.map(r=>[r.revision,r.actor_role,r.previous_values[0].value,r.values_snapshot[0].value]),[[2,'PSYCHOLOGIST','0.00','2.50'],[3,'CLIENT','2.50','-3.00']])
  const historyPath=clientRoot+'/'+linked.membershipId+'/results'
  const history=await get(historyPath+'?limit=50',client()),row=history.items.find((item:{recordId:string})=>item.recordId===record.recordId)
  assert.equal(row.source,'EXTERNAL_ASSIGNMENT');assert.equal(row.revision,3);assert.equal(row.authorRole,'CLIENT')
  assert.ok(!('attemptId' in row)&&!('submittedAt' in row)&&!('slotNo' in row))
  assert.deepEqual(row.result.scales,[{scaleId:values[0].fieldId,label:'Quantity',aggregation:'MANUAL',status:'COMPLETE',value:'-3.00'},{scaleId:values[1].fieldId,label:'Optional',aggregation:'MANUAL',status:'INCOMPLETE',value:null}])
  assert.doesNotMatch(JSON.stringify(row),/https:\/\/|pointsMilli|coefficientMilli|answers|sourceNote/)
  const trendPath=historyPath+'/trend?methodKind=EXTERNAL&versionId='+method.versionId+'&scaleId='+values[0].fieldId
  const trend=await get(trendPath,client());assert.equal(trend.total,1);assert.equal(trend.items[0].value,'-3.00')
  assert.deepEqual(trend.scale,{scaleId:values[0].fieldId,label:'Quantity',aggregation:'MANUAL'})
  await denied(await req(trendPath.replace('methodKind=EXTERNAL&',''),undefined,client()),404,'NOT_FOUND')
  await denied(await req(trendPath.replace(method.versionId,v2.versionId),undefined,client()),404,'NOT_FOUND')
  assert.deepEqual(await counts(),prior)
  const ownerAssigned=(await (await req(psychPath(),assignedInput(method.versionId),psych())).json()).assignment
  const ownerResultPath=psychPath()+'/'+ownerAssigned.id+'/external-result'
  const ownerInput={...input,clientRequestId:randomUUID()}
  const ownerCreated=await req(ownerResultPath,ownerInput,psych());assert.equal(ownerCreated.status,201)
  const ownerRecord=(await ownerCreated.json()).record;assert.equal(ownerRecord.authorRole,'PSYCHOLOGIST')
  const clientOwnerPath=clientPath()+'/'+ownerAssigned.id+'/external-result';assert.equal((await get(clientOwnerPath,client())).canEdit,false)
  await denied(await req(clientOwnerPath,{...change,clientRequestId:randomUUID()},client(),'PATCH'),404,'NOT_FOUND')
  const ownerCorrected=await req(ownerResultPath,{...change,clientRequestId:randomUUID()},psych(),'PATCH');assert.equal(ownerCorrected.status,200)
  // Historical external entries are owner-only and do not fabricate completion.
  const ownerHistory='/api/v1/psychologist/client-cards/'+linked.cardId+'/results'
  const hp=ownerHistory+'/external-history',catalog=hp+'/method-versions'
  const versions=await get(catalog+'?limit=50',psych())
  assert.equal(versions.total,2);assert.deepEqual(versions.items,[method,v2])
  assert.deepEqual((await get(catalog+'?page=2&limit=1',psych())).items,[v2])
  await denied(await req(catalog,undefined,psych(other,otherToken)),404,'NOT_FOUND')
  await denied(await req(catalog+'?page=1&page=2',undefined,psych()),422,'VALIDATION_ERROR')
  const historical={clientRequestId:randomUUID(),methodVersionId:method.versionId,protocolVersionId:record.protocol.versionId,stageId:record.stage.id,
    date:'2020-01-02',timeZone:'UTC',visibility:'OWNER_ONLY',values}
  const priorScope=await get(historyPath+'?limit=50',client()),priorTrend=await get(trendPath,client())
  const progress=async()=> (await db.query("SELECT (SELECT count(*)::int FROM client_test_assignments) assignments,(SELECT count(*)::int FROM client_test_attempts) attempts,(SELECT count(*)::int FROM client_test_occurrences) occurrences,(SELECT count(*)::int FROM client_external_results) results")).rows[0]
  const priorProgress=await progress()
  await denied(await req(hp,historical,client()),401,'UNAUTHENTICATED')
  await denied(await req(hp,historical,{Cookie:'pf_admin_session='+adminToken,'X-Expected-Psychologist-Id':owner.id}),401,'UNAUTHENTICATED')
  await denied(await req(hp,historical,psych(other,otherToken)),404,'NOT_FOUND')
  await denied(await req(hp,{...historical,methodVersionId:foreignMethod.versionId},psych()),404,'NOT_FOUND')
  await denied(await req(hp,{...historical,stageId:randomUUID()},psych()),404,'NOT_FOUND')
  await denied(await req(hp,{...historical,date:'9999-12-31'},psych()),422,'VALIDATION_ERROR')
  await denied(await req(hp,{...historical,timeZone:'Moon/Base'},psych()),422,'VALIDATION_ERROR')
  await denied(await req(hp,{...historical,values:[{...values[0],value:'10.01'},values[1]]},psych()),422,'VALIDATION_ERROR')
  await denied(await req(hp,{...historical,values:[{...values[0],value:'1e3'},values[1]]},psych()),422,'VALIDATION_ERROR')
  const made=await req(hp,historical,psych());assert.equal(made.status,201);const historicalRecord=(await made.json()).record
  assert.equal(historicalRecord.source,'EXTERNAL_HISTORY');assert.equal(historicalRecord.authorRole,'PSYCHOLOGIST')
  assert.equal(historicalRecord.result.visibility,'OWNER_ONLY');assert.equal(historicalRecord.result.released,false)
  assert.deepEqual(historicalRecord.result.scales,[{scaleId:values[0].fieldId,label:'Quantity',aggregation:'MANUAL',status:'COMPLETE',value:'0.00'},{scaleId:values[1].fieldId,label:'Optional',aggregation:'MANUAL',status:'INCOMPLETE',value:null}])
  assert.ok(!('assignmentId' in historicalRecord)&&!('attemptId' in historicalRecord))
  const replay=await req(hp,{...historical,values:[...values].reverse()},psych());assert.equal(replay.status,200);assert.deepEqual((await replay.json()).record,historicalRecord)
  await denied(await req(hp,{...historical,date:'2020-01-03'},psych()),409,'HISTORY_CONFLICT')
  assert.deepEqual(await get(historyPath+'?limit=50',client()),priorScope)
  assert.deepEqual(await get(trendPath,client()),priorTrend)
  assert.equal((await get(ownerHistory+'/trend?methodKind=EXTERNAL&versionId='+method.versionId+'&scaleId='+values[0].fieldId,psych())).total,priorTrend.total+1)
  const release=hp+'/'+historicalRecord.recordId+'/release'
  await denied(await req(release,{},psych(other,otherToken)),404,'NOT_FOUND')
  await denied(await req(release,undefined,psych(),'POST'),422,'VALIDATION_ERROR')
  const bom=await fetch(url+release,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...psych()},body:'\uFEFF'})
  ids.add(bom.headers.get('X-Request-Id')!);await denied(bom,422,'VALIDATION_ERROR')
  assert.deepEqual(await get(trendPath,client()),priorTrend)
  for(let i=0;i<2;i++){const r=await req(release,{},psych());assert.equal(r.status,200);assert.deepEqual(await r.json(),{released:true})}
  const mixed=await get(trendPath,client());assert.equal(mixed.total,priorTrend.total+1)
  assert.equal(mixed.items[0].source,'EXTERNAL_HISTORY');assert.equal(mixed.items[0].recordId,historicalRecord.recordId);assert.equal(mixed.items[0].value,'0.00')
  const shared=(await get(historyPath+'?limit=50',client())).items.find((row:{recordId:string})=>row.recordId===historicalRecord.recordId)
  assert.ok(!('visibility' in shared.result)&&!('released' in shared.result))
  assert.deepEqual(await progress(),priorProgress)
  for(const table of ['client_external_results','client_external_result_corrections','external_method_versions']){
    await db.query('SAVEPOINT external_immutable')
    const key=table==='client_external_result_corrections'?'record_id':'id'
    const id=table==='external_method_versions'?method.versionId:record.recordId
    await assert.rejects(db.query('UPDATE '+table+' SET '+key+'='+key+' WHERE '+key+'=$1',[id]),{code:'23514'})
    await db.query('ROLLBACK TO SAVEPOINT external_immutable')
  }
})

test('Excel scoped template, file preview and edited mixed rows are read-only with stable duplicate warnings',async()=>{
  await new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve()))
  await startServer()
  const path='/api/v1/psychologist/client-cards/'+linked.cardId+'/results/import'
  const card=(await db.query('SELECT protocol_version_id,stage_id FROM client_cards WHERE id=$1',[linked.cardId])).rows[0]
  const methods=(await db.query(`SELECT v.id,v.fields FROM external_method_versions v JOIN external_methods m ON m.id=v.method_id
    WHERE m.owner_psychologist_id=$1 ORDER BY v.version_number`,[owner.id])).rows
  assert.ok(methods.length)
  const current=methods[0],otherMethod=(await db.query(`SELECT v.id FROM external_method_versions v JOIN external_methods m ON m.id=v.method_id WHERE m.owner_psychologist_id=$1`,[other.id])).rows[0]
  const builtIn=(await db.query('SELECT test_version_id,protocol_version_id,stage_id,actual_date::text date FROM client_historical_results WHERE card_id=$1 LIMIT 1',[linked.cardId])).rows[0]
  const before=(await db.query(`SELECT (SELECT count(*) FROM client_test_assignments) assignments,(SELECT count(*) FROM client_test_attempts) attempts,
    (SELECT count(*) FROM client_historical_results) history,(SELECT count(*) FROM client_external_historical_results) external_history,
    (SELECT count(*) FROM client_external_results) external_results`)).rows
  const template=await req(path+'/template',undefined,psych());assert.equal(template.status,200)
  assert.match(template.headers.get('content-type')!,/spreadsheetml/)
  assert.equal(template.headers.get('cache-control'),'no-store')
  const bytes=Buffer.from(await template.arrayBuffer())
  const upload=await fetch(url+path+'/preview-file',{method:'POST',headers:{Origin:origin,'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',...psych()},body:bytes})
  ids.add(upload.headers.get('X-Request-Id')!);assert.equal(upload.status,200);assert.deepEqual(await upload.json(),{rows:[],readyCount:0,errorCount:0,warningCount:0,previewHash:null})
  await denied(await req(path+'/template',undefined,psych(other,otherToken)),404,'NOT_FOUND')
  await denied(await req(path+'/template',undefined,client()),401,'UNAUTHENTICATED')
  const base={source:'EXTERNAL',versionId:current.id,protocolVersionId:card.protocol_version_id,stageId:card.stage_id,date:'2020-01-02',timeZone:'UTC',visibility:'OWNER_ONLY',scores:['0',null]}
  const built={source:'BUILT_IN',versionId:builtIn.test_version_id,protocolVersionId:builtIn.protocol_version_id,stageId:builtIn.stage_id,date:builtIn.date,timeZone:'UTC',visibility:'CLIENT_VISIBLE',scores:['0',null,'-1.50']}
  const input={rows:[{...base,rowNumber:2},{...base,rowNumber:3},{...base,rowNumber:4,versionId:otherMethod.id},{...base,rowNumber:5,scores:['10000000']},{...base,rowNumber:6,date:'2020-02-30'},{...built,rowNumber:7}]}
  const preview=await req(path+'/preview',input,psych());assert.equal(preview.status,200)
  const body=await preview.json();assert.equal(body.readyCount,3);assert.equal(body.errorCount,3)
  assert.deepEqual(body.rows[0].normalized.values,[{fieldId:current.fields[0].id,value:'0.00'},{fieldId:current.fields[1].id,value:null}])
  assert.ok(body.rows[0].warnings.some((w:{scope:string})=>w.scope==='WORKBOOK'));assert.ok(body.rows[0].warnings.some((w:{scope:string})=>w.scope==='HISTORY'))
  assert.deepEqual(body.rows[2].errors,[{field:'versionId',code:'NOT_FOUND'}])
  assert.ok(body.rows[3].errors.some((e:{code:string})=>e.code==='OUT_OF_RANGE'))
  assert.equal(body.rows[4].normalized,null)
  assert.equal(body.rows[5].normalized.source,'BUILT_IN')
  assert.deepEqual(body.rows[0].input.scores,['0',null,null,null,null,null,null,null,null,null])
  await denied(await req(path+'/preview',{rows:[{...base,rowNumber:2},{...base,rowNumber:2}]},psych()),422,'VALIDATION_ERROR')
  await denied(await req(path+'/preview',input,psych(other,otherToken)),404,'NOT_FOUND')
  await denied(await req(path+'/preview',input,client()),401,'UNAUTHENTICATED')
  const bad=await fetch(url+path+'/preview-file',{method:'POST',headers:{Origin:origin,'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',...psych()},body:Buffer.from('not a ZIP')})
  ids.add(bad.headers.get('X-Request-Id')!);await denied(bad,422,'INVALID_WORKBOOK')
  assert.deepEqual((await db.query(`SELECT (SELECT count(*) FROM client_test_assignments) assignments,(SELECT count(*) FROM client_test_attempts) attempts,
    (SELECT count(*) FROM client_historical_results) history,(SELECT count(*) FROM client_external_historical_results) external_history,
    (SELECT count(*) FROM client_external_results) external_results`)).rows,before)
})

test('Excel confirm atomically creates mixed historical records, freezes replay, rejects stale and unacknowledged duplicates',async()=>{
  await new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve()));await startServer()
  const path='/api/v1/psychologist/client-cards/'+linked.cardId+'/results/import'
  const historyPath='/api/v1/psychologist/client-cards/'+linked.cardId+'/results'
  const clientHistory=clientRoot+'/'+linked.membershipId+'/results'
  const card=(await db.query('SELECT protocol_version_id,stage_id FROM client_cards WHERE id=$1',[linked.cardId])).rows[0]
  const method=(await db.query(`SELECT v.id,v.fields FROM external_method_versions v JOIN external_methods m ON m.id=v.method_id
    WHERE m.owner_psychologist_id=$1 ORDER BY v.version_number LIMIT 1`,[owner.id])).rows[0]
  const builtin=(await db.query('SELECT test_version_id,protocol_version_id,stage_id FROM client_historical_results WHERE card_id=$1 LIMIT 1',[linked.cardId])).rows[0]
  const externalRow={rowNumber:3,source:'EXTERNAL',versionId:method.id,protocolVersionId:card.protocol_version_id,stageId:card.stage_id,date:'2010-01-02',timeZone:'UTC',visibility:'OWNER_ONLY',scores:['0',null]}
  const builtinRow={rowNumber:2,source:'BUILT_IN',versionId:builtin.test_version_id,protocolVersionId:builtin.protocol_version_id,stageId:builtin.stage_id,date:'2010-01-01',timeZone:'UTC',visibility:'CLIENT_VISIBLE',scores:['0',null,'-1.50']}
  const rows=[externalRow,builtinRow]
  const preview=async(rows:unknown[])=>{const r=await req(path+'/preview',{rows},psych());assert.equal(r.status,200);return r.json()}
  const before=async()=> (await db.query(`SELECT (SELECT count(*)::int FROM client_test_assignments) assignments,(SELECT count(*)::int FROM client_test_attempts) attempts,
    (SELECT count(*)::int FROM client_test_occurrences) occurrences,(SELECT count(*)::int FROM client_historical_results) builtin,
    (SELECT count(*)::int FROM client_external_historical_results) external,(SELECT count(*)::int FROM client_history_import_batches) batches,
    (SELECT count(*)::int FROM client_history_import_items) items`)).rows[0]
  const prior=await before()
  const initial=await preview(rows);assert.equal(initial.readyCount,2);assert.equal(initial.warningCount,0);assert.match(initial.previewHash,/^[0-9a-f]{64}$/)
  assert.equal((await preview([...rows].reverse())).previewHash,initial.previewHash)
  assert.equal((await preview([{...builtinRow,date:'2020-99-01'}])).previewHash,null)
  const input={batchRequestId:randomUUID(),expectedPreviewHash:initial.previewHash,acknowledgeDuplicates:false,rows}
  await denied(await req(path+'/confirm',input,psych(other,otherToken)),404,'NOT_FOUND')
  await denied(await req(path+'/confirm',input,client()),401,'UNAUTHENTICATED')
  await denied(await req(path+'/confirm',{...input,rows:[{...builtinRow,date:'2020-99-01'}]},psych()),422,'VALIDATION_ERROR')
  await denied(await req(path+'/confirm',{...input,expectedPreviewHash:'0'.repeat(64)},psych()),409,'IMPORT_PREVIEW_CHANGED')
  assert.deepEqual(await before(),prior)
  const confirmed=await req(path+'/confirm',input,psych());assert.equal(confirmed.status,201);const receipt=await confirmed.json()
  assert.equal(receipt.insertedCount,2);assert.deepEqual(receipt.records.map((r:{rowNumber:number;source:string})=>[r.rowNumber,r.source]),[[2,'MANUAL_HISTORY'],[3,'EXTERNAL_HISTORY']])
  await db.query('SET CONSTRAINTS history_import_batch_count,history_import_item_count IMMEDIATE')
  await db.query('SET CONSTRAINTS history_import_batch_count,history_import_item_count DEFERRED')
  const after=await before();assert.deepEqual(after,{...prior,builtin:prior.builtin+1,external:prior.external+1,batches:prior.batches+1,items:prior.items+2})
  const retry=await req(path+'/confirm',{...input,rows:[...rows].reverse()},psych());assert.equal(retry.status,200);assert.deepEqual(await retry.json(),receipt)
  await denied(await req(path+'/confirm',{...input,acknowledgeDuplicates:true},psych()),409,'IMPORT_BATCH_CONFLICT')
  await denied(await req(path+'/confirm',{...input,batchRequestId:randomUUID()},psych()),409,'IMPORT_PREVIEW_CHANGED')
  const duplicate=await preview(rows);assert.equal(duplicate.warningCount,2)
  const duplicateInput={...input,batchRequestId:randomUUID(),expectedPreviewHash:duplicate.previewHash}
  await denied(await req(path+'/confirm',duplicateInput,psych()),409,'IMPORT_DUPLICATE_ACK_REQUIRED')
  const history=await (await req(historyPath+'?limit=50',undefined,psych())).json(),ownerRows=history.items.filter((r:{recordId:string})=>receipt.records.some((item:{recordId:string})=>item.recordId===r.recordId))
  assert.equal(ownerRows.length,2);assert.ok(ownerRows.every((r:{entrySource:string})=>r.entrySource==='EXCEL_IMPORT'))
  const visible=await (await req(clientHistory+'?limit=50',undefined,client())).json()
  assert.equal(visible.items.find((r:{recordId:string})=>r.recordId===receipt.records[0].recordId).entrySource,'EXCEL_IMPORT')
  assert.ok(!visible.items.some((r:{recordId:string})=>r.recordId===receipt.records[1].recordId))
  const graph=await (await req(clientHistory+'/trend?methodKind=EXTERNAL&versionId='+method.id+'&scaleId='+method.fields[0].id,undefined,client())).json()
  assert.ok(!graph.items.some((r:{recordId:string})=>r.recordId===receipt.records[1].recordId))
  assert.deepEqual(await before(),after)
  // Force a failure on the second row AFTER the first insert to prove the request savepoint
  // rolls back both the first historical row and receipt. Test-only function/trigger rolls back.
  const badRows=[{...builtinRow,date:'2011-01-01'},{...externalRow,date:'2011-01-02'}]
  const badPreview=await preview(badRows)
  await db.query(`CREATE FUNCTION reject_synthetic_import_row() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
    IF NEW.actual_date=DATE '2011-01-02' THEN RAISE EXCEPTION 'Synthetic rollback check' USING ERRCODE='23514'; END IF;RETURN NEW;END;$$;
    CREATE TRIGGER reject_synthetic_import_row BEFORE INSERT ON client_external_historical_results FOR EACH ROW EXECUTE FUNCTION reject_synthetic_import_row()`)
  const rejected=await req(path+'/confirm',{...input,batchRequestId:randomUUID(),rows:badRows,expectedPreviewHash:badPreview.previewHash},psych())
  assert.equal(rejected.status,500);assert.deepEqual(await before(),after)
  await db.query('DROP TRIGGER reject_synthetic_import_row ON client_external_historical_results;DROP FUNCTION reject_synthetic_import_row()')
  const acknowledged=await req(path+'/confirm',{...duplicateInput,acknowledgeDuplicates:true},psych())
  assert.equal(acknowledged.status,201);assert.equal((await acknowledged.json()).insertedCount,2)
  assert.deepEqual(await before(),{...after,builtin:after.builtin+1,external:after.external+1,batches:after.batches+1,items:after.items+2})
  for(const table of ['client_history_import_batches','client_history_import_items']){
    await db.query('SAVEPOINT import_immutable')
    const col=table==='client_history_import_batches'?'id':'batch_id'
    await assert.rejects(db.query('UPDATE '+table+' SET '+col+'='+col+' WHERE '+col+'=$1',[receipt.batchId]),{code:'23514'})
    await db.query('ROLLBACK TO SAVEPOINT import_immutable')
  }
})

test('dashboard counts full owned population beyond preview caps, actual completions, excludes historical and foreign changes',async()=>{
  await new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve()));await startServer()
  const path='/api/v1/psychologist/dashboard'
  const get=async()=>{const r=await req(path,undefined,psych());assert.equal(r.status,200);return r.json()}
  const before=await get()
  const counts=(await db.query(`SELECT
    (SELECT count(*)::int FROM client_test_assignments WHERE owner_psychologist_id=$1) assignments,
    (SELECT count(*)::int FROM client_test_attempts t JOIN client_test_assignments a ON a.id=t.assignment_id WHERE a.owner_psychologist_id=$1 AND t.status='SUBMITTED')+
    (SELECT count(*)::int FROM client_external_results r JOIN client_test_assignments a ON a.id=r.assignment_id WHERE a.owner_psychologist_id=$1) completed`,[owner.id])).rows[0]
  assert.equal(before.metrics.assignments,counts.assignments);assert.equal(before.metrics.completedPassages,counts.completed);assert.ok(counts.completed>0)
  assert.equal(before.recentAssignments.length,4);assert.ok(before.metrics.assignments>4)
  // Other psychologist gets a new assignment; our complete snapshot cannot change.
  await assignmentService(db).create(other.id,foreignLinked.cardId,built(foreignVersion.versionId))
  assert.deepEqual(await get(),before)
  const card=(await db.query('SELECT protocol_version_id,stage_id FROM client_cards WHERE id=$1',[linked.cardId])).rows[0]
  for(let i=0;i<3;i++)await linkedCard(owner,card.protocol_version_id,card.stage_id,linked)
  const after=await get()
  assert.equal(after.metrics.linkedClients,before.metrics.linkedClients+3)
  assert.equal(after.clients.length,4);assert.equal(after.metrics.assignments,before.metrics.assignments)
  assert.equal(after.metrics.completedPassages,before.metrics.completedPassages)
  // Revoked and expired/latest locked invitations are not active.
  const base=await clientCardRepository(db).create(owner.id,{protocolVersionId:card.protocol_version_id,stageId:card.stage_id,clientRequestId:randomUUID()})
  assert.equal((await get()).metrics.activeInvitations,after.metrics.activeInvitations+1)
  await clientCardRepository(db).revoke(owner.id,base.card.id,base.card.invitation.id)
  assert.equal((await get()).metrics.activeInvitations,after.metrics.activeInvitations)
})

test('global assignments pagination and analytics are real, complete, source-aware and strictly owner scoped',async()=>{
  await new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve()));await startServer()
  const main='/api/v1/psychologist/dashboard',tasks=main+'/assignments',analytics=main+'/analytics'
  const get=async(path:string,headers:Record<string,string>=psych())=>{const r=await req(path,undefined,headers);assert.equal(r.status,200);return r.json()}
  const empty=await get(tasks,psych(emptyOwner,emptyToken));assert.deepEqual(empty,{items:[],page:1,limit:20,total:0})
  assert.deepEqual(await get(analytics,psych(emptyOwner,emptyToken)),{metrics:{linkedClients:0,assignments:0,completedPassages:0,activeInvitations:0},assignmentProgress:{noRecordedCompletion:0,partiallyCompleted:0,fullyCompleted:0,linkOnly:0},passages:{builtIn:0,external:0},history:{manualBuiltIn:0,manualExternal:0,importedBuiltIn:0,importedExternal:0}})
  for(const path of [tasks,analytics]){
    await denied(await req(path),401,'UNAUTHENTICATED')
    await denied(await req(path,undefined,client()),401,'UNAUTHENTICATED')
    await denied(await req(path,undefined,{Cookie:'pf_admin_session='+adminToken,'X-Expected-Psychologist-Id':owner.id}),401,'UNAUTHENTICATED')
    await denied(await req(path,undefined,{...psych(),'X-Expected-Psychologist-Id':other.id}),409,'SESSION_CHANGED')
    await denied(await req(path+'?owner='+other.id,undefined,psych()),422,'VALIDATION_ERROR')
  }
  for(const query of ['?page=0','?page=10001','?limit=51','?limit=1.5','?page=1&page=2','?limit=1&limit=2','?page=-1','?limit=NaN'])
    await denied(await req(tasks+query,undefined,psych()),422,'VALIDATION_ERROR')
  await denied(await req(analytics+'?page=1',undefined,psych()),422,'VALIDATION_ERROR')
  // Ensure pagination is exercised beyond the default 20 regardless of fixtures above.
  let total=(await get(tasks)).total
  while(total<23){await assignmentService(db).create(owner.id,linked.cardId,built(ownVersion.versionId));total++}
  const first=await get(tasks),secondPage=await get(tasks+'?page=2&limit=20'),all=await get(tasks+'?limit=50')
  assert.equal(first.total,total);assert.equal(first.items.length,20);assert.equal(secondPage.total,total)
  assert.equal(secondPage.items.length,total-20);assert.deepEqual([...first.items,...secondPage.items],all.items)
  assert.equal(new Set(all.items.map((item:{assignmentId:string})=>item.assignmentId)).size,total)
  assert.deepEqual(await get(tasks+'?page=10000&limit=1'),{items:[],page:10000,limit:1,total})
  const home=await get(main);assert.deepEqual(home.recentAssignments,all.items.slice(0,4))
  assert.ok(all.items.some((item:{linkOnly:boolean;completed:number|null})=>item.linkOnly&&item.completed===null))
  assert.ok(all.items.some((item:{completed:number|null;total:number})=>item.completed!==null&&item.completed>0&&item.completed<item.total))
  assert.ok(all.items.some((item:{availability:string;completed:number|null;total:number})=>item.availability==='COMPLETED'&&item.completed===item.total))
  assert.ok(all.items.some((item:{availability:string})=>item.availability==='NOT_YET_OPEN'))
  assert.doesNotMatch(JSON.stringify(all),/https:\/\/|sourceNote|answer|tokenHash|codeHash|invitationId|login/i)
  const data=await get(analytics);assert.deepEqual(data.metrics,home.metrics)
  const expected={noRecordedCompletion:0,partiallyCompleted:0,fullyCompleted:0,linkOnly:0}
  for(const assignment of all.items){if(assignment.linkOnly)expected.linkOnly++
    else if(assignment.completed===0)expected.noRecordedCompletion++
    else if(assignment.completed===assignment.total)expected.fullyCompleted++
    else expected.partiallyCompleted++}
  assert.deepEqual(data.assignmentProgress,expected);assert.equal(Object.values(expected).reduce((a,b)=>a+b,0),total)
  const counts=(await db.query(`SELECT
    (SELECT count(*)::int FROM client_test_attempts t JOIN client_test_assignments a ON a.id=t.assignment_id WHERE a.owner_psychologist_id=$1 AND t.status='SUBMITTED') AS builtin,
    (SELECT count(*)::int FROM client_external_results r JOIN client_test_assignments a ON a.id=r.assignment_id WHERE a.owner_psychologist_id=$1) AS external,
    (SELECT count(*)::int FROM client_historical_results r WHERE r.owner_psychologist_id=$1 AND NOT EXISTS(SELECT 1 FROM client_history_import_items i WHERE i.historical_record_id=r.id)) AS "manualBuiltIn",
    (SELECT count(*)::int FROM client_external_historical_results r WHERE r.owner_psychologist_id=$1 AND NOT EXISTS(SELECT 1 FROM client_history_import_items i WHERE i.external_historical_record_id=r.id)) AS "manualExternal",
    (SELECT count(*)::int FROM client_historical_results r WHERE r.owner_psychologist_id=$1 AND EXISTS(SELECT 1 FROM client_history_import_items i WHERE i.historical_record_id=r.id)) AS "importedBuiltIn",
    (SELECT count(*)::int FROM client_external_historical_results r WHERE r.owner_psychologist_id=$1 AND EXISTS(SELECT 1 FROM client_history_import_items i WHERE i.external_historical_record_id=r.id)) AS "importedExternal"
  `,[owner.id])).rows[0]
  assert.deepEqual(data.passages,{builtIn:counts.builtin,external:counts.external})
  assert.equal(data.metrics.completedPassages,counts.builtin+counts.external)
  assert.deepEqual(data.history,{manualBuiltIn:counts.manualBuiltIn,manualExternal:counts.manualExternal,importedBuiltIn:counts.importedBuiltIn,importedExternal:counts.importedExternal})
  assert.ok(Object.values(data.history).every(n=>Number(n)>0))
  const foreignPage=await get(tasks,psych(other,otherToken))
  assert.ok(foreignPage.items.every((item:{cardId:string})=>item.cardId===foreignLinked.cardId))
  assert.ok(!foreignPage.items.some((item:{assignmentId:string})=>all.items.some((own:{assignmentId:string})=>own.assignmentId===item.assignmentId)))
  await assignmentService(db).create(other.id,foreignLinked.cardId,built(foreignVersion.versionId))
  assert.deepEqual(await get(tasks+'?limit=50'),all);assert.deepEqual(await get(analytics),data)
})

test('owner explicitly changes linked card stage, preserves old passage and pinned assignment, captures new stage at submit',async()=>{
  const path=root+'/'+linked.cardId+'/stage-transition'
  const preview=await req(path,undefined,psych());assert.equal(preview.status,200)
  const initial=await preview.json()
  assert.equal(initial.stageRevision,1);assert.equal(initial.stages.length,2);assert.deepEqual(initial.recommendations,[])
  const target=initial.stages.find((s:{id:string})=>s.id!==initial.currentStageId).id
  await denied(await req(path,undefined,psych(other,otherToken)),404,'NOT_FOUND')
  await denied(await req(root+'/'+unlinked+'/stage-transition',undefined,psych()),404,'NOT_FOUND')
  await denied(await req(path,undefined,{...psych(),'X-Expected-Psychologist-Id':other.id}),409,'SESSION_CHANGED')
  await denied(await req(path,undefined,client()),401,'UNAUTHENTICATED')
  await denied(await req(path,{clientRequestId:randomUUID(),expectedStageRevision:1,targetStageId:randomUUID()},psych()),404,'NOT_FOUND')
  await denied(await req(path,{clientRequestId:randomUUID(),expectedStageRevision:1,targetStageId:initial.currentStageId},psych()),422,'VALIDATION_ERROR')
  const assign=(await assignmentService(db).create(owner.id,linked.cardId,built(ownVersion.versionId,{...schedule,mode:'afterCompletion',total:2,intervalDays:1,earlyOpeningDays:1}))).assignment
  const first=(await (await req(occurrencePath(assign.id),undefined,client())).json()).items[0]
  const old=await completeOccurrence(assign.id,first.id)
  const secondSlot=(await (await req(occurrencePath(assign.id),undefined,client())).json()).items[1]
  const secondPath=occurrencePath(assign.id)+'/'+secondSlot.id+'/attempt'
  assert.equal((await req(secondPath,{},client())).status,201)
  assert.equal((await req(secondPath,{expectedRevision:1,position:1,answers:requiredAnswers()},client(),'PATCH')).status,200)
  const body={clientRequestId:randomUUID(),expectedStageRevision:1,targetStageId:target}
  const countBefore=(await db.query('SELECT count(*)::int n FROM client_test_assignments WHERE card_id=$1',[linked.cardId])).rows[0].n
  const changed=await req(path,body,psych());assert.equal(changed.status,201)
  const receipt=(await changed.json()).transition
  assert.equal(receipt.fromStageId,initial.currentStageId);assert.equal(receipt.toStageId,target);assert.equal(receipt.toRevision,2)
  const replay=await req(path,body,psych());assert.equal(replay.status,200);assert.deepEqual((await replay.json()).transition,receipt)
  await denied(await req(path,{...body,targetStageId:initial.currentStageId},psych()),409,'STAGE_TRANSITION_CONFLICT')
  await denied(await req(path,{...body,clientRequestId:randomUUID()},psych()),409,'STAGE_TRANSITION_CONFLICT')
  const complete=await req(secondPath+'/submit',{expectedRevision:2},client());assert.equal(complete.status,200)
  const newAttempt=(await complete.json()).attempt
  const projection=(await db.query(`SELECT t.id,t.stage_id,cc.stage_id AS effective,cc.stage_revision FROM client_test_attempts t
    JOIN client_test_attempt_completion_context cc ON cc.attempt_id=t.id WHERE t.id=ANY($1::uuid[]) ORDER BY t.slot_no`,[[old.id,newAttempt.id]])).rows
  assert.deepEqual(projection,[{id:old.id,stage_id:initial.currentStageId,effective:initial.currentStageId,stage_revision:1},{id:newAttempt.id,stage_id:initial.currentStageId,effective:target,stage_revision:2}])
  const home=await req(path,undefined,psych());assert.equal(home.status,200);assert.equal((await home.json()).currentStageId,target)
  const history=await req(root+'/'+linked.cardId+'/results?limit=50',undefined,psych());assert.equal(history.status,200)
  const rows=(await history.json()).items.filter((r:{recordId:string})=>[old.id,newAttempt.id].includes(r.recordId))
  assert.equal(rows.length,2);assert.equal(rows.find((r:{recordId:string})=>r.recordId===old.id).stage.id,initial.currentStageId);assert.equal(rows.find((r:{recordId:string})=>r.recordId===newAttempt.id).stage.id,target)
  assert.equal((await db.query('SELECT count(*)::int n FROM client_test_assignments WHERE card_id=$1',[linked.cardId])).rows[0].n,countBefore)
  const back=await req(path,{clientRequestId:randomUUID(),expectedStageRevision:2,targetStageId:initial.currentStageId},psych());assert.equal(back.status,201)
  const oldReplay=await req(path,body,psych());assert.equal(oldReplay.status,200);assert.deepEqual((await oldReplay.json()).transition,receipt)
  const latest=await req(path,undefined,psych());assert.equal((await latest.json()).stageRevision,3)
  await db.query('SAVEPOINT direct_stage')
  await assert.rejects(db.query('UPDATE client_cards SET stage_id=$2,stage_revision=4 WHERE id=$1',[linked.cardId,target]),{code:'23514'})
  await db.query('ROLLBACK TO SAVEPOINT direct_stage');await db.query('RELEASE SAVEPOINT direct_stage')
  await db.query('SAVEPOINT immutable_context')
  await assert.rejects(db.query('UPDATE client_test_attempt_completion_context SET stage_id=$2 WHERE attempt_id=$1',[old.id,target]),{code:'23514'})
  await db.query('ROLLBACK TO SAVEPOINT immutable_context');await db.query('RELEASE SAVEPOINT immutable_context')
  assert.equal((await db.query('SELECT count(*)::int n FROM client_card_stage_transitions WHERE card_id=$1',[linked.cardId])).rows[0].n,2)
  // Middleware sees committed unlocked session; transaction guard must still
  // detect the locked row visible to its own SQL transaction.
  await db.query('SAVEPOINT stage_lock')
  await db.query('UPDATE auth_sessions SET locked_at=clock_timestamp(),lock_generation=$2 WHERE token_hash=$1',[hashSessionToken(ownerToken),randomUUID()])
  await denied(await req(path,undefined,psych()),423,'SESSION_LOCKED')
  await denied(await req(path,{clientRequestId:randomUUID(),expectedStageRevision:3,targetStageId:target},psych()),423,'SESSION_LOCKED')
  await db.query('ROLLBACK TO SAVEPOINT stage_lock');await db.query('RELEASE SAVEPOINT stage_lock')
})

test('explicit stage recommendations, edit/continue/finish and new, frozen replay and immutable old submitted history',async()=>{
  const path=root+'/'+linked.cardId+'/stage-transition'
  const current=await (await req(path,undefined,psych())).json()
  const target=current.stages.find((s:{id:string})=>s.id!==current.currentStageId).id
  const config=(stageId:string)=>'/api/v1/psychologist/protocols/versions/'+current.protocolVersionId+'/stages/'+stageId+'/recommendations'
  const v1=await publish(owner,'Synthetic stage suggestion')
  const repo=testTemplateRepository(db),draft=await repo.startDraft(owner,v1.templateId,v1.versionId)
  const saved=await repo.saveDraft(owner,draft.templateId,{expectedRevision:draft.revision,expectedBaseVersionId:draft.baseVersionId,
    title:'Synthetic stage suggestion v2',author:'',instructions:'Generic',questions:[{id:randomUUID(),type:'TEXT',prompt:'Optional neutral text',required:false}]})
  const v2=await repo.publishDraft(owner,saved.templateId,saved.revision,saved.baseVersionId)
  const empty=await req(config(target),undefined,psych());assert.equal(empty.status,200);assert.deepEqual(await empty.json(),{revision:0,items:[]})
  await denied(await req(config(target),undefined,psych(other,otherToken)),404,'NOT_FOUND')
  await denied(await req(config(target),{expectedRevision:0,items:[{kind:'BUILT_IN',versionId:foreignVersion.versionId}]},psych(),'PUT'),404,'NOT_FOUND')
  await denied(await req(config(target),{expectedRevision:0,items:[{kind:'BUILT_IN',versionId:v1.versionId},{kind:'BUILT_IN',versionId:v2.versionId}]},psych(),'PUT'),422,'VALIDATION_ERROR')
  const write=await req(config(target),{expectedRevision:0,items:[{kind:'BUILT_IN',versionId:v2.versionId}]},psych(),'PUT')
  assert.equal(write.status,200);const configured=await write.json();assert.equal(configured.revision,1);assert.equal(configured.items[0].versionId,v2.versionId);assert.equal(configured.items[0].templateKind,'UNSCORED')
  await denied(await req(config(target),{expectedRevision:0,items:[]},psych(),'PUT'),409,'RECOMMENDATIONS_CONFLICT')
  const oldInput=built(v1.versionId,{...schedule,mode:'afterCompletion',total:3,intervalDays:1,earlyOpeningDays:1})
  const old=(await assignmentService(db).create(owner.id,linked.cardId,oldInput)).assignment
  const oldSlots=(await (await req(occurrencePath(old.id),undefined,client())).json()).items
  const firstPath=occurrencePath(old.id)+'/'+oldSlots[0].id+'/attempt'
  const first=await req(firstPath,{},client());assert.equal(first.status,201)
  assert.equal((await req(firstPath+'/submit',{expectedRevision:1},client())).status,200)
  const firstId=(await first.json()).attempt.id
  const next=(await (await req(occurrencePath(old.id),undefined,client())).json()).items[1]
  const secondPath=occurrencePath(old.id)+'/'+next.id+'/attempt'
  assert.equal((await req(secondPath,{},client())).status,201)
  const nextItem=built(v2.versionId,oldInput.schedule)
  const plan={expectedStageRevision:current.stageRevision,targetStageId:target,expectedRecommendationsRevision:1,items:[nextItem]}
  const getPreview=async (input:unknown)=>{const response=await req(path+'/preview',input,psych());assert.equal(response.status,200,await response.clone().text());return response.json()}
  const preview=await getPreview(plan)
  assert.equal(preview.items[0].logicalId,v1.templateId);assert.equal(preview.items[0].conflicts.length,1);assert.equal(preview.items[0].conflicts[0].assignment.id,old.id)
  const transitionBefore=(await db.query('SELECT count(*)::int n FROM client_card_stage_transitions WHERE card_id=$1',[linked.cardId])).rows[0].n
  const choose={...plan,clientRequestId:randomUUID(),previewHash:preview.previewHash,resolutions:[{itemRequestId:nextItem.clientRequestId,action:'CONTINUE',assignmentIds:[old.id]}]}
  await denied(await req(path+'/confirm',{...choose,resolutions:[{itemRequestId:nextItem.clientRequestId,action:'CREATE',assignmentIds:[]}]},psych()),409,'STAGE_TRANSITION_CONFLICT')
  const confirmed=await req(path+'/confirm',choose,psych());assert.equal(confirmed.status,201,await confirmed.clone().text())
  const receipt=await confirmed.json();assert.deepEqual(receipt.continuedAssignmentIds,[old.id]);assert.deepEqual(receipt.createdAssignmentIds,[]);assert.deepEqual(receipt.finishedAssignmentIds,[])
  const replay=await req(path+'/confirm',choose,psych());assert.equal(replay.status,200);assert.deepEqual(await replay.json(),receipt)
  await denied(await req(path+'/confirm',{...choose,previewHash:'f'.repeat(64)},psych()),409,'STAGE_TRANSITION_CONFLICT')
  const still=await req(secondPath,undefined,client());assert.equal(still.status,200);assert.equal((await still.json()).attempt.status,'DRAFT')
  const versionPinned=await db.query('SELECT test_version_id FROM client_test_assignments WHERE id=$1',[old.id]);assert.equal(versionPinned.rows[0].test_version_id,v1.versionId)
  const replaceItem=built(v2.versionId)
  const replacePlan={expectedStageRevision:receipt.transition.toRevision,targetStageId:current.currentStageId,expectedRecommendationsRevision:0,items:[replaceItem]}
  const replacePreview=await getPreview(replacePlan);assert.equal(replacePreview.items[0].conflicts[0].assignment.id,old.id)
  const replace={...replacePlan,clientRequestId:randomUUID(),previewHash:replacePreview.previewHash,resolutions:[{itemRequestId:replaceItem.clientRequestId,action:'FINISH_AND_NEW',assignmentIds:[old.id]}]}
  const replaced=await req(path+'/confirm',replace,psych());assert.equal(replaced.status,201,await replaced.clone().text())
  const final=await replaced.json();assert.deepEqual(final.finishedAssignmentIds,[old.id]);assert.equal(final.createdAssignmentIds.length,1)
  const after=await (await req(occurrencePath(old.id),undefined,client())).json()
  assert.equal(after.items.length,1);assert.equal(after.nextOccurrenceId,null);assert.ok(!('total' in after)&&!('finishedAt' in after))
  assert.equal(after.items[0].status,'SUBMITTED')
  await denied(await req(secondPath,undefined,client()),404,'NOT_FOUND')
  await denied(await req(secondPath,{},client()),404,'NOT_FOUND')
  await denied(await req(secondPath,{expectedRevision:1,position:0,answers:[]},client(),'PATCH'),404,'NOT_FOUND')
  await denied(await req(secondPath+'/submit',{expectedRevision:1},client()),404,'NOT_FOUND')
  await denied(await req(occurrencePath(old.id)+'/'+next.id,undefined,client()),404,'NOT_FOUND')
  const completed=await req(firstPath,undefined,client());assert.equal(completed.status,200);assert.equal((await completed.json()).attempt.status,'SUBMITTED')
  const oldReceipt=await req(path+'/confirm',choose,psych());assert.equal(oldReceipt.status,200);assert.deepEqual(await oldReceipt.json(),receipt)
  const items=(await (await req(psychPath()+'?limit=50',undefined,psych())).json()).items
  const closed=items.find((i:{id:string})=>i.id===old.id);assert.equal(closed.schedule.availability,'FINISHED')
  const fresh=items.find((i:{id:string})=>i.id===final.createdAssignmentIds[0]);assert.equal(fresh.source.versionId,v2.versionId);assert.equal(fresh.stageId,current.currentStageId)
  const history=await db.query('SELECT status FROM client_test_attempts WHERE id=$1',[firstId]);assert.equal(history.rows[0].status,'SUBMITTED')
  assert.equal((await db.query('SELECT count(*)::int n FROM client_card_stage_transitions WHERE card_id=$1',[linked.cardId])).rows[0].n,transitionBefore+2)
  assert.equal((await db.query('SELECT count(*)::int n FROM client_test_assignment_finishes WHERE assignment_id=$1',[old.id])).rows[0].n,1)
})

test('recommendation preview stale and ambiguous conflicts fail closed; external replacement and late row failure are atomic',async()=>{
  const base=await stageTransitionService(db).preview(ownerToken,owner.id,linked.cardId)
  const stageA=base.stages[0]!.id,stageB=base.stages[1]!.id
  const c=await linkedCard(owner,base.protocolVersionId,stageA,linked)
  const service=stageTransitionService(db).recommendations
  const testVersion=await publish(owner,'Synthetic conflict candidate')
  const otherVersion=await publish(owner,'Synthetic second selected candidate')
  const method=(await externalService(db).createMethod(ownerToken,owner.id,{clientRequestId:randomUUID(),title:'Synthetic measurement',fields:[{label:'Value',min:'0.00',max:'10.00'}]})).method
  const extSource={kind:'EXTERNAL' as const,methodVersionId:method.versionId,title:'Synthetic external entry',url:'https://example.org/synthetic',sourceNote:''}
  const config=await service.put(ownerToken,owner.id,base.protocolVersionId,stageB,{expectedRevision:0,items:[{kind:'BUILT_IN',versionId:testVersion.versionId},extSource]})
  assert.equal(config.revision,1);assert.deepEqual(config.items.map(i=>i.kind),['BUILT_IN','EXTERNAL'])
  const input=built(testVersion.versionId)
  const emptyPlan={expectedStageRevision:1,targetStageId:stageB,expectedRecommendationsRevision:1,items:[input]}
  const preview=await service.previewPlan(ownerToken,owner.id,c.cardId,emptyPlan);assert.deepEqual(preview.items[0]!.conflicts,[])
  const first=await assignmentService(db).create(owner.id,c.cardId,built(testVersion.versionId))
  await assert.rejects(service.confirmPlan(ownerToken,owner.id,c.cardId,{...emptyPlan,clientRequestId:randomUUID(),previewHash:preview.previewHash,resolutions:[{itemRequestId:input.clientRequestId,action:'CREATE',assignmentIds:[]}]}),{code:'STAGE_TRANSITION_CONFLICT'})
  const second=await assignmentService(db).create(owner.id,c.cardId,built(testVersion.versionId))
  const ambiguous=await service.previewPlan(ownerToken,owner.id,c.cardId,emptyPlan);assert.equal(ambiguous.items[0]!.conflicts.length,2)
  const ambiguousIds=ambiguous.items[0]!.conflicts.map(r=>r.assignment.id)
  assert.deepEqual(new Set(ambiguousIds),new Set([first.assignment.id,second.assignment.id]))
  await assert.rejects(service.confirmPlan(ownerToken,owner.id,c.cardId,{...emptyPlan,clientRequestId:randomUUID(),previewHash:ambiguous.previewHash,resolutions:[{itemRequestId:input.clientRequestId,action:'FINISH_AND_NEW',assignmentIds:ambiguousIds}]}),{code:'STAGE_TRANSITION_CONFLICT'})
  const oldExternal=(await assignmentService(db).create(owner.id,c.cardId,{clientRequestId:randomUUID(),schedule,source:extSource})).assignment
  const replacement={clientRequestId:randomUUID(),schedule,source:extSource}
  const newBuilt=built(otherVersion.versionId)
  const plan={expectedStageRevision:1,targetStageId:stageB,expectedRecommendationsRevision:1,items:[replacement,newBuilt]}
  const selection=await service.previewPlan(ownerToken,owner.id,c.cardId,plan)
  assert.equal(selection.items[0]!.conflicts[0]!.assignment.id,oldExternal.id);assert.deepEqual(selection.items[1]!.conflicts,[])
  const request={...plan,clientRequestId:randomUUID(),previewHash:selection.previewHash,resolutions:[{itemRequestId:replacement.clientRequestId,action:'FINISH_AND_NEW' as const,assignmentIds:[oldExternal.id]},{itemRequestId:newBuilt.clientRequestId,action:'CREATE' as const,assignmentIds:[]}]}
  const metrics=async()=> (await db.query(`SELECT (SELECT count(*)::int FROM client_card_stage_transitions WHERE card_id=$1) AS transitions,
    (SELECT count(*)::int FROM client_test_assignments WHERE card_id=$1) AS assignments,
    (SELECT count(*)::int FROM client_test_assignment_finishes WHERE assignment_id=$2) AS finishes`,[c.cardId,oldExternal.id])).rows[0]
  const before=await metrics()
  // A late insert failure after stage event + closure + first assignment must
  // roll back the entire confirmation, not leave a half-replaced series.
  await db.query(`CREATE FUNCTION reject_synthetic_stage_selection() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
    IF NEW.client_request_id='${newBuilt.clientRequestId}'::uuid THEN RAISE EXCEPTION 'Synthetic rollback check' USING ERRCODE='23514'; END IF; RETURN NEW; END; $$;
    CREATE TRIGGER reject_synthetic_stage_selection BEFORE INSERT ON client_test_assignments FOR EACH ROW EXECUTE FUNCTION reject_synthetic_stage_selection()`)
  await db.query('SAVEPOINT stage_atomic')
  await assert.rejects(service.confirmPlan(ownerToken,owner.id,c.cardId,request),{code:'23514'})
  await db.query('ROLLBACK TO SAVEPOINT stage_atomic');await db.query('RELEASE SAVEPOINT stage_atomic')
  assert.deepEqual(await metrics(),before)
  await db.query('DROP TRIGGER reject_synthetic_stage_selection ON client_test_assignments; DROP FUNCTION reject_synthetic_stage_selection()')
  const successful=await service.confirmPlan(ownerToken,owner.id,c.cardId,request)
  assert.equal(successful.created,true);assert.equal(successful.createdAssignmentIds.length,2);assert.deepEqual(successful.finishedAssignmentIds,[oldExternal.id])
  const oldPath=clientPath(c.membershipId)+'/'+oldExternal.id+'/external-result'
  await denied(await req(oldPath,undefined,client(c)),409,'ASSIGNMENT_FINISHED')
  await denied(await req(oldPath,{clientRequestId:randomUUID(),date:schedule.firstDate,values:[{fieldId:method.fields[0]!.id,value:'0.00'}]},client(c)),409,'ASSIGNMENT_FINISHED')
  await assert.rejects(stageTransitionService(db).confirm(ownerToken,owner.id,c.cardId,{clientRequestId:request.clientRequestId,expectedStageRevision:1,targetStageId:stageB}),{code:'STAGE_TRANSITION_CONFLICT'})
  assert.deepEqual(await metrics(),{transitions:before.transitions+1,assignments:before.assignments+2,finishes:before.finishes+1})
})

test('primary intake private draft, explicit submit, scope isolation, zero and paired NA, idempotent immutable lifecycle',async()=>{
  const path=clientRoot+'/'+linked.membershipId+'/intake',ownerPath=root+'/'+linked.cardId+'/intake'
  const initial=await req(path,undefined,client());assert.equal(initial.status,200);const blank=await initial.json()
  assert.equal(blank.status,'NOT_STARTED');assert.equal(blank.revision,0);assert.equal(blank.position,1)
  const ownerInitial=await req(ownerPath,undefined,psych());assert.equal(ownerInitial.status,200);assert.deepEqual(await ownerInitial.json(),{schemaVersion:1,status:'NOT_STARTED',submittedAt:null,answers:null})
  await denied(await req(path,undefined,client(foreignLinked)),404,'NOT_FOUND')
  await denied(await req(ownerPath,undefined,psych(other,otherToken)),404,'NOT_FOUND')
  await denied(await req(root+'/'+unlinked+'/intake',undefined,psych()),404,'NOT_FOUND')
  await denied(await req(path,undefined,{...client(),'X-Expected-Client-Id':randomUUID()}),409,'SESSION_CHANGED')
  await denied(await req(path+'/submit',{schemaVersion:1,expectedRevision:0},client()),422,'INTAKE_INCOMPLETE')
  const answers={q1:'  Synthetic alias  ',q2:0,q3:100,q4:'NOT_APPLICABLE',q5:'NOT_APPLICABLE',q6:0,q7:'  Synthetic neutral response  ',q8:['  First  ','Second','Third']}
  const incomplete={schemaVersion:1,expectedRevision:0,position:4,answers:{...answers,q7:null}}
  const invalid={...incomplete,answers:{...answers,q5:0}}
  await denied(await req(path,invalid,client(),'PATCH'),422,'VALIDATION_ERROR')
  const saved=await req(path,incomplete,client(),'PATCH');assert.equal(saved.status,200);const draft=await saved.json()
  assert.equal(draft.status,'DRAFT');assert.equal(draft.revision,1);assert.equal(draft.position,4);assert.equal(draft.answers.q2,0)
  const draftReplay=await req(path,incomplete,client(),'PATCH');assert.equal(draftReplay.status,200);assert.deepEqual(await draftReplay.json(),draft)
  assert.deepEqual(await (await req(ownerPath,undefined,psych())).json(),{schemaVersion:1,status:'DRAFT',submittedAt:null,answers:null})
  const independent=await req(clientRoot+'/'+second.membershipId+'/intake',undefined,client(second));assert.equal((await independent.json()).status,'NOT_STARTED')
  await denied(await req(path+'/submit',{schemaVersion:1,expectedRevision:1},client()),422,'INTAKE_INCOMPLETE')
  await denied(await req(path,{...incomplete,position:5},client(),'PATCH'),409,'INTAKE_CONFLICT')
  const complete=await req(path,{schemaVersion:1,expectedRevision:1,position:8,answers},client(),'PATCH');assert.equal(complete.status,200)
  const receipt=await req(path+'/submit',{schemaVersion:1,expectedRevision:2},client());assert.equal(receipt.status,200);const final=await receipt.json()
  assert.equal(final.status,'SUBMITTED');assert.equal(final.revision,3);assert.equal(final.answers.q1,'Synthetic alias');assert.equal(final.answers.q7,'Synthetic neutral response');assert.deepEqual(final.answers.q8,['First','Second','Third'])
  assert.deepEqual(await (await req(path+'/submit',{schemaVersion:1,expectedRevision:2},client())).json(),final)
  await denied(await req(path+'/submit',{schemaVersion:1,expectedRevision:3},client()),409,'INTAKE_CONFLICT')
  await denied(await req(path,{schemaVersion:1,expectedRevision:3,position:1,answers},client(),'PATCH'),409,'INTAKE_CONFLICT')
  assert.deepEqual(await (await req(ownerPath,undefined,psych())).json(),{schemaVersion:1,status:'SUBMITTED',submittedAt:final.submittedAt,answers:final.answers})
  await db.query('SAVEPOINT intake_locked')
  await db.query('UPDATE auth_sessions SET locked_at=clock_timestamp(),lock_generation=$2 WHERE token_hash=$1',[hashSessionToken(ownerToken),randomUUID()])
  await denied(await req(ownerPath,undefined,psych()),423,'SESSION_LOCKED')
  await db.query('ROLLBACK TO SAVEPOINT intake_locked');await db.query('RELEASE SAVEPOINT intake_locked')
  await db.query('SAVEPOINT immutable_intake')
  await assert.rejects(db.query('UPDATE client_intakes SET revision=revision+1 WHERE membership_id=$1',[linked.membershipId]),{code:'23514'})
  await db.query('ROLLBACK TO SAVEPOINT immutable_intake');await db.query('RELEASE SAVEPOINT immutable_intake')
})
