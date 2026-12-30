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
import type {AttemptTransactionRunner} from '../src/modules/test-attempts/attempt.routes.js'
import type {Answer} from '../src/modules/test-attempts/attempt.schemas.js'
import {createHash,randomBytes} from 'node:crypto'
import {assignmentCreate,type AssignmentInput} from '../src/modules/test-assignments/assignment.schemas.js'
import type {AssignmentTransactionRunner} from '../src/modules/test-assignments/assignment.routes.js'
import {addCalendarDays} from '../src/modules/therapy-domain/series-schedule.js'

const origin=process.env.APP_ORIGIN??'',root='/api/v1/psychologist/client-cards',clientRoot='/api/v1/client/memberships'
const tables=['protocol_templates','protocol_versions','protocol_stages','test_templates','test_template_versions','test_template_drafts','external_test_links','client_cards','client_invitations','client_accounts','client_login_reservations','client_memberships','client_sessions','client_invitation_setups','client_credential_throttles','client_test_assignments','client_test_attempts']
let db:PoolClient,server:Server,url:string,owner:ProtocolActor,other:ProtocolActor,admin:TestTemplateActor,ownerToken:string,otherToken:string
let ownVersion:{versionId:string;templateId:string;versionNumber:number;title:string},foreignVersion:typeof ownVersion,globalVersion:typeof ownVersion
let linked:{cardId:string;membershipId:string;clientId:string;cookie:string},second:typeof linked,foreignLinked:typeof linked,unlinked:string
let schedule:AssignmentInput['schedule'],firstBuiltId:string,firstExternalId:string,futureId:string,attemptIdValue:string,completedRevision:number; let qText:string,qChoice:string,qNumber:string
const ids=new Set<string>()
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
  owner={role:'PSYCHOLOGIST',id:randomUUID()};other={role:'PSYCHOLOGIST',id:randomUUID()};admin={role:'ADMIN',id:randomUUID()};ownerToken=newSessionToken();otherToken=newSessionToken()
  await db.query('BEGIN');await fixture(owner.id,ownerToken);await fixture(other.id,otherToken);await db.query('COMMIT');await db.query('BEGIN')
  await db.query("INSERT INTO admin_accounts(id,email_normalized,display_name,password_hash) VALUES($1,$2,'Synthetic admin','not-a-login-hash')",[admin.id,'assignment-admin-'+admin.id+'@example.test'])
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
  const runAttempt:AttemptTransactionRunner=async work=>{
    await db.query('SAVEPOINT attempt_http')
    try{const result=await work(attemptService(db));await db.query('RELEASE SAVEPOINT attempt_http');return result}
    catch(e){await db.query('ROLLBACK TO SAVEPOINT attempt_http');await db.query('RELEASE SAVEPOINT attempt_http');throw e}
  }
  server=createServer(createApp(undefined,undefined,undefined,undefined,runner,runAttempt))
  await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)})
  const addr=server.address();assert.ok(addr&&typeof addr!=='string');url='http://127.0.0.1:'+addr.port
})
after(async()=>{
  try{
    if(server?.listening)await new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve()))
    if(db){
      await db.query('ROLLBACK');await auditService.flush();await verify(db);await db.query('BEGIN')
      try{await db.query('DELETE FROM audit_logs WHERE request_id=ANY($1::uuid[])',[[...ids]])
        await db.query('DELETE FROM auth_sessions WHERE user_id=ANY($1::uuid[])',[[owner.id,other.id]])
        await db.query('DELETE FROM users WHERE id=ANY($1::uuid[])',[[owner.id,other.id]]);await db.query('COMMIT')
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
    await a.query(`CREATE TABLE protocol_stages(version_id uuid,id uuid,PRIMARY KEY(version_id,id));
      CREATE TABLE client_accounts(id uuid PRIMARY KEY,login text,password_hash text,recovery_hash text,credential_version int);
      CREATE TABLE client_sessions(id uuid PRIMARY KEY,client_id uuid,credential_version int,token_hash bytea,expires_at timestamptz,revoked_at timestamptz);
      CREATE TABLE client_memberships(id uuid PRIMARY KEY,card_id uuid,client_id uuid,invitation_id uuid);
      CREATE TABLE client_invitations(id uuid PRIMARY KEY,card_id uuid,consumed_at timestamptz,revoked_at timestamptz);
      CREATE TABLE test_template_versions(id uuid PRIMARY KEY,kind text,title text,author text,instructions text,questions jsonb);
      CREATE TABLE client_test_assignments(id uuid PRIMARY KEY,card_id uuid,owner_psychologist_id uuid,kind text,test_version_id uuid,
        protocol_version_id uuid,stage_id uuid,time_zone text,opens_on date);`)
    const migrationPath='../migrations/1797682128554_create-client-test-attempts.mjs'
    const migration=await import(migrationPath) as {up(pgm:{sql(s:string):void}):void}
    let sql='';migration.up({sql(s){sql=s}});assert.ok(sql);await a.query(sql)
    const actor=randomUUID(),membership=randomUUID(),card=randomUUID(),invite=randomUUID(),version=randomUUID(),protocol=randomUUID(),stage=randomUUID(),assignment=randomUUID(),question=randomUUID()
    const token=randomBytes(32).toString('base64url')
    const tokenHash=createHash('sha256').update('client-session-v1\0').update(Buffer.from(token,'base64url')).digest()
    await a.query("INSERT INTO client_accounts VALUES($1,'CL-0000000000000000','Synthetic','Synthetic',1)",[actor])
    await a.query("INSERT INTO client_sessions VALUES($1,$2,1,$3,now()+interval '1 hour',NULL)",[randomUUID(),actor,tokenHash])
    await a.query('INSERT INTO protocol_stages VALUES($1,$2)',[protocol,stage])
    await a.query('INSERT INTO client_invitations VALUES($1,$2,now(),NULL)',[invite,card])
    await a.query('INSERT INTO client_memberships VALUES($1,$2,$3,$4)',[membership,card,actor,invite])
    await a.query("INSERT INTO test_template_versions VALUES($1,'UNSCORED','Synthetic race','','',$2::jsonb)",[version,JSON.stringify([{id:question,type:'NUMBER',prompt:'Generic race value',required:true,min:-5,max:5}])])
    await a.query("INSERT INTO client_test_assignments VALUES($1,$2,$3,'BUILT_IN',$4,$5,$6,'UTC',DATE '2000-01-01')",[assignment,card,randomUUID(),version,protocol,stage])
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
    const rows=(await a.query('SELECT status,revision,answers FROM client_test_attempts')).rows
    assert.equal(rows.length,1);assert.equal(rows[0].revision,3);assert.equal(rows[0].status,'SUBMITTED');assert.deepEqual(rows[0].answers,[{questionId:question,type:'NUMBER',value:0}])
  }finally{
    await a.query('ROLLBACK');if(pending)await pending.catch(()=>undefined);await b.query('ROLLBACK')
    await a.query('RESET search_path');await b.query('RESET search_path')
    if(created){
      assert.match(name,/^attempt_race_[a-f0-9]{32}$/)
      const tables=(await a.query('SELECT tablename FROM pg_tables WHERE schemaname=$1',[name])).rows.map(r=>r.tablename)
      assert.ok(tables.every(t=>['protocol_stages','client_accounts','client_sessions','client_memberships','client_invitations','test_template_versions','client_test_assignments','client_test_attempts'].includes(t)))
      await a.query('DROP SCHEMA "'+name+'" CASCADE');assert.equal((await a.query('SELECT to_regnamespace($1) schema',[name])).rows[0].schema,null)
    }
    a.release();b.release()
  }
})