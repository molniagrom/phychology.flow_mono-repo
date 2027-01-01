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
import {assignmentCreate,type AssignmentInput} from '../src/modules/test-assignments/assignment.schemas.js'
import type {AssignmentTransactionRunner} from '../src/modules/test-assignments/assignment.routes.js'
import {addCalendarDays} from '../src/modules/therapy-domain/series-schedule.js'

const origin=process.env.APP_ORIGIN??'',root='/api/v1/psychologist/client-cards',clientRoot='/api/v1/client/memberships'
const tables=['protocol_templates','protocol_versions','protocol_stages','test_templates','test_template_versions','test_template_drafts','external_test_links','client_cards','client_invitations','client_accounts','client_login_reservations','client_memberships','client_sessions','client_invitation_setups','client_credential_throttles','client_test_assignments','client_test_occurrences','client_test_occurrence_decisions']
let db:PoolClient,server:Server,url:string,owner:ProtocolActor,other:ProtocolActor,admin:TestTemplateActor,ownerToken:string,otherToken:string
let ownVersion:{versionId:string;templateId:string;versionNumber:number;title:string},foreignVersion:typeof ownVersion,globalVersion:typeof ownVersion
let linked:{cardId:string;membershipId:string;clientId:string;cookie:string},second:typeof linked,foreignLinked:typeof linked,unlinked:string
let schedule:AssignmentInput['schedule'],firstBuiltId:string,firstExternalId:string,futureId:string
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
  ownVersion=await publish(owner,'Personal V1');foreignVersion=await publish(other,'Foreign V1');globalVersion=await publish(admin,'Shared V1')
  const today=(await db.query("SELECT to_char((statement_timestamp() AT TIME ZONE 'Europe/Chisinau')::date,'YYYY-MM-DD') AS date")).rows[0].date
  schedule={mode:'single',total:1,firstDate:today,timeZone:'Europe/Chisinau',earlyOpeningDays:0}
  server=createServer(createApp(undefined,undefined,undefined,undefined,runner))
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
async function req(path:string,body?:unknown,extra:Record<string,string>={}){
  const r=await fetch(url+path,{method:body===undefined?'GET':'POST',headers:{Origin:origin,'Content-Type':'application/json',...extra},body:body===undefined?undefined:JSON.stringify(body)})
  ids.add(r.headers.get('X-Request-Id')!);assert.equal(r.headers.get('Cache-Control'),'no-store');assert.equal(r.headers.get('Referrer-Policy'),'no-referrer')
  return r
}
async function denied(r:Response,status:number,code:string){assert.equal(r.status,status);assert.equal((await r.json()).error.code,code)}
function built(versionId:string,custom:AssignmentInput['schedule']=schedule):AssignmentInput{
  return {clientRequestId:randomUUID(),schedule:custom,source:{kind:'BUILT_IN',versionId,resultVisibility:'AFTER_REVIEW'}}
}
const external=():AssignmentInput=>({clientRequestId:randomUUID(),schedule,source:{kind:'EXTERNAL',title:'Synthetic external',url:'https://example.org/synthetic#generic',sourceNote:'Psych-only source note'}})

test('authenticated actor and linked owner enforcement; strict single-schedule payload and safe URLs',async()=>{
  await denied(await req(psychPath()),401,'UNAUTHENTICATED')
  await denied(await req(psychPath(),built(ownVersion.versionId),{...psych(),Origin:'https://bad.invalid'}),403,'ORIGIN_FORBIDDEN')
  await denied(await req(psychPath(),built(ownVersion.versionId),{...psych(other,otherToken),'X-Expected-Psychologist-Id':owner.id}),409,'SESSION_CHANGED')
  await denied(await req(psychPath(),built(ownVersion.versionId),psych(other,otherToken)),404,'NOT_FOUND')
  await denied(await req(psychPath(unlinked),built(ownVersion.versionId),psych()),404,'NOT_FOUND')
  await denied(await req(psychPath(),built(foreignVersion.versionId),psych()),404,'NOT_FOUND')
  const catalog=testTemplateRepository(db),draft=await catalog.createBlankDraft(owner),questionId=randomUUID()
  const saved=await catalog.saveDraft(owner,draft.templateId,{expectedRevision:draft.revision,expectedBaseVersionId:null,title:'Synthetic author score',author:'',instructions:'',questions:[{id:questionId,type:'NUMBER',prompt:'Quantity',min:0,max:10,required:false}],scoringPlan:{schemaVersion:1,scales:[{id:randomUUID(),aggregation:'SUM',terms:[{questionId,kind:'NUMBER',min:0,max:10,reverse:false,coefficientMilli:1000}]}]}})
  const scored=await catalog.publishDraft(owner,draft.templateId,saved.revision,saved.baseVersionId)
  assert.equal(scored.kind,'SCORED')
  const request=built(scored.versionId)
  await denied(await req(psychPath(),{...request,source:{...request.source,resultVisibility:'FULL'}},psych()),422,'VALIDATION_ERROR')
  await db.query('SAVEPOINT assign_scored')
  assert.equal((await req(psychPath(),request,psych())).status,201)
  await db.query('ROLLBACK TO SAVEPOINT assign_scored')
  await denied(await req(psychPath(),{...built(ownVersion.versionId),cardId:foreignLinked.cardId},psych()),422,'VALIDATION_ERROR')
  await denied(await req(psychPath(),{...built(ownVersion.versionId),schedule:{...schedule,mode:'calendar'}},psych()),422,'VALIDATION_ERROR')
  await denied(await req(psychPath(),{...built(ownVersion.versionId),schedule:{...schedule,firstDate:'2027-02-29'}},psych()),422,'VALIDATION_ERROR')
  await denied(await req(psychPath(),{...built(ownVersion.versionId),schedule:{...schedule,timeZone:'+02:00'}},psych()),422,'VALIDATION_ERROR')
  for(const unsafe of ['http://example.org/x','https://user@example.org/x','https://127.0.0.1/x','https://example.org/x?q=secret']){
    const input=external();assert.equal(input.source.kind,'EXTERNAL')
    input.source.url=unsafe
    assert.equal(assignmentCreate.safeParse(input).success,false)
  }
  await denied(await req(psychPath()+'?limit=1&limit=2',undefined,psych()),422,'VALIDATION_ERROR')
  assert.equal((await db.query('SELECT count(*)::int n FROM client_test_assignments')).rows[0].n,0)
})
test('create, exact canonical replay, conflict, shared original and separate same-version assignment',async()=>{
  const input=built(ownVersion.versionId)
  const created=await req(psychPath(),input,psych());assert.equal(created.status,201)
  const first=(await created.json()).assignment;firstBuiltId=first.id
  assert.equal(first.source.versionId,ownVersion.versionId);assert.equal(first.source.resultVisibility,'AFTER_REVIEW')
  assert.deepEqual(Object.keys(first.schedule).sort(),['availability','earlyOpeningDays','firstDate','mode','opensOn','timeZone','total'])
  assert.equal(first.schedule.availability,'AVAILABLE')
  const replay=await req(psychPath(),input,psych());assert.equal(replay.status,200);assert.deepEqual((await replay.json()).assignment,first)
  await denied(await req(psychPath(),{...input,schedule:{...schedule,earlyOpeningDays:1}},psych()),409,'ASSIGNMENT_CONFLICT')
  const another=await req(psychPath(),built(ownVersion.versionId),psych());assert.equal(another.status,201);assert.notEqual((await another.json()).assignment.id,firstBuiltId)
  const shared=await req(psychPath(),built(globalVersion.versionId),psych());assert.equal(shared.status,201)
  const ext=await req(psychPath(),external(),psych());assert.equal(ext.status,201);const extDto=(await ext.json()).assignment;firstExternalId=extDto.id;assert.equal(extDto.source.sourceNote,'Psych-only source note')
  const page=await req(psychPath()+'?limit=1',undefined,psych());assert.equal(page.status,200);const contents=await page.json();assert.equal(contents.total,4);assert.equal(contents.items.length,1)
})
test('timezone-civil opening gate, list never returns URL/questions/note, exact pinned version',async()=>{
  const tomorrow=addCalendarDays(schedule.firstDate,1)
  const future=await req(psychPath(),built(ownVersion.versionId,{...schedule,firstDate:tomorrow}),psych());assert.equal(future.status,201)
  const f=(await future.json()).assignment;futureId=f.id;assert.equal(f.schedule.availability,'NOT_YET_OPEN')
  const early=await req(psychPath(),built(ownVersion.versionId,{...schedule,firstDate:tomorrow,earlyOpeningDays:1}),psych());assert.equal(early.status,201)
  assert.equal((await early.json()).assignment.schedule.availability,'AVAILABLE_EARLY')
  await denied(await req(clientPath()+'/'+futureId,undefined,client()),409,'ASSIGNMENT_NOT_OPEN')
  const page=await req(clientPath(),undefined,client());assert.equal(page.status,200);const summary=await page.json();assert.equal(summary.total,6)
  assert.ok(!JSON.stringify(summary).includes('https://'));assert.ok(!JSON.stringify(summary).includes('Neutral prompt'));assert.ok(!JSON.stringify(summary).includes('Psych-only source note'));assert.ok(!JSON.stringify(summary).includes('resultVisibility'))
  const repo=testTemplateRepository(db),draft=await repo.startDraft(owner,ownVersion.templateId,ownVersion.versionId)
  const saved=await repo.saveDraft(owner,draft.templateId,{expectedRevision:draft.revision,expectedBaseVersionId:draft.baseVersionId,title:'Personal V2',author:'',instructions:'Different',questions:[{id:randomUUID(),type:'TEXT',prompt:'Updated prompt',required:true}]})
  const v2=await repo.publishDraft(owner,draft.templateId,saved.revision,saved.baseVersionId)
  assert.equal(v2.versionNumber,2)
  const exact=await req(clientPath()+'/'+firstBuiltId,undefined,client());assert.equal(exact.status,200)
  const pinned=(await exact.json()).assignment;assert.equal(pinned.source.versionId,ownVersion.versionId);assert.equal(pinned.content.questions[0].prompt,'Neutral prompt')
  const ext=await req(clientPath()+'/'+firstExternalId,undefined,client());assert.equal(ext.status,200)
  const extDto=(await ext.json()).assignment;assert.deepEqual(extDto.content,{kind:'EXTERNAL',title:'Synthetic external',url:'https://example.org/synthetic#generic'});assert.ok(!JSON.stringify(extDto).includes('sourceNote'))
})
test('client scope is actual account AND exact membership, foreign direct ids and stale actor denied',async()=>{
  await denied(await req(clientPath()),401,'UNAUTHENTICATED')
  await denied(await req(clientPath(),undefined,{Cookie:'pf_session='+ownerToken,'X-Expected-Client-Id':linked.clientId}),401,'UNAUTHENTICATED')
  await denied(await req(clientPath(),undefined,{...client(),'X-Expected-Client-Id':foreignLinked.clientId}),409,'SESSION_CHANGED')
  await denied(await req(clientPath(),undefined,client(foreignLinked)),404,'NOT_FOUND')
  await denied(await req(clientPath()+'/'+firstBuiltId,undefined,client(foreignLinked)),404,'NOT_FOUND')
  await denied(await req(clientPath(second.membershipId)+'/'+firstBuiltId,undefined,client()),404,'NOT_FOUND')
  const empty=await req(clientPath(second.membershipId),undefined,client());assert.equal(empty.status,200);assert.equal((await empty.json()).total,0)
})
test('malformed privileged JSON cannot leak keys; DB immutability and differing time zones',async()=>{
  const badId=randomUUID()
  await db.query("INSERT INTO test_template_versions(id,template_id,version_number,title,questions) VALUES($1,$2,99,'Synthetic corrupted import',$3::jsonb)",[badId,ownVersion.templateId,JSON.stringify([{id:randomUUID(),type:'TEXT',required:false,prompt:'Synthetic',score:42}])])
  // Use repository directly to keep per-actor HTTP limiter tests independent.
  const repo=assignmentService(db)
  const invalid=await repo.create(owner.id,linked.cardId,built(badId))
  await denied(await req(clientPath()+'/'+invalid.assignment.id,undefined,client()),404,'NOT_FOUND')
  await db.query('SAVEPOINT immutable_assignment')
  await assert.rejects(db.query("UPDATE client_test_assignments SET first_date=first_date+1 WHERE id=$1",[firstBuiltId]))
  await db.query('ROLLBACK TO SAVEPOINT immutable_assignment')
  const dates=(await db.query("SELECT to_char((statement_timestamp() AT TIME ZONE 'Pacific/Kiritimati')::date,'YYYY-MM-DD') east, to_char((statement_timestamp() AT TIME ZONE 'Pacific/Pago_Pago')::date,'YYYY-MM-DD') west")).rows[0]
  assert.ok(dates.east>dates.west)
  const east=await repo.create(owner.id,linked.cardId,built(ownVersion.versionId,{...schedule,firstDate:dates.east,timeZone:'Pacific/Kiritimati'}))
  const west=await repo.create(owner.id,linked.cardId,built(ownVersion.versionId,{...schedule,firstDate:dates.east,timeZone:'Pacific/Pago_Pago'}))
  assert.equal(east.assignment.schedule.availability,'AVAILABLE');assert.equal(west.assignment.schedule.availability,'NOT_YET_OPEN')
})
test('real concurrent request replay serializes on linked card without duplicate insert',async()=>{
  const name='assignment_race_'+randomUUID().replaceAll('-','')
  assert.match(name,/^assignment_race_[a-f0-9]{32}$/)
  const a=await pool.connect(),b=await pool.connect();let created=false,pending:Promise<unknown>|undefined
  try{
    await verify(a);await verify(b);await a.query('CREATE SCHEMA "'+name+'"');created=true
    await a.query('SET search_path TO "'+name+'"');await b.query('SET search_path TO "'+name+'"')
    assert.equal((await a.query('SELECT current_schema() schema')).rows[0].schema,name)
    assert.equal((await b.query('SELECT current_schema() schema')).rows[0].schema,name)
    await a.query(`CREATE TABLE users(id uuid PRIMARY KEY);
      CREATE TABLE protocol_stages(version_id uuid,id uuid,PRIMARY KEY(version_id,id));
      CREATE TABLE client_cards(id uuid PRIMARY KEY,owner_psychologist_id uuid,protocol_version_id uuid,stage_id uuid);
      CREATE TABLE client_invitations(id uuid PRIMARY KEY,card_id uuid,consumed_at timestamptz,revoked_at timestamptz);
      CREATE TABLE client_memberships(card_id uuid PRIMARY KEY,invitation_id uuid,id uuid UNIQUE DEFAULT gen_random_uuid());
      CREATE TABLE test_templates(id uuid PRIMARY KEY,scope text,owner_psychologist_id uuid);
      CREATE TABLE test_template_versions(id uuid PRIMARY KEY,template_id uuid,version_number int,title text);`)
    const migrationPath='../migrations/1797682128553_create-client-test-assignments.mjs'
    const migration=await import(migrationPath) as {up(pgm:{sql(s:string):void}):void}
    let sql='';migration.up({sql(s){sql=s}});assert.ok(sql);await a.query(sql)
    for(const path of ['../migrations/1797682128554_create-client-test-attempts.mjs','../migrations/1797682128555_create-client-test-occurrences.mjs','../migrations/1797682128556_create-client-test-occurrence-decisions.mjs']){
      const next=await import(path) as {up(pgm:{sql(s:string):void}):void}
      sql='';next.up({sql(s){sql=s}});assert.ok(sql);await a.query(sql)
    }
    await a.query('ALTER TABLE client_test_assignments ADD COLUMN external_method_version_id uuid,ADD COLUMN external_catalog_version_id uuid; CREATE TABLE external_catalog_blocked_urls(url text,released_at timestamptz); CREATE TABLE client_external_results(assignment_id uuid PRIMARY KEY); CREATE TABLE client_test_assignment_finishes(assignment_id uuid PRIMARY KEY,finished_at timestamptz)')
    await a.query("CREATE FUNCTION lock_external_catalog_url(p_url text) RETURNS void LANGUAGE sql AS $$ SELECT pg_advisory_xact_lock(hashtextextended('external-catalog-url-v1:'||p_url,0)); $$")
    const actor=randomUUID(),card=randomUUID(),version=randomUUID(),stage=randomUUID(),invite=randomUUID()
    await a.query('INSERT INTO users VALUES($1)',[actor])
    await a.query('INSERT INTO protocol_stages VALUES($1,$2)',[version,stage])
    await a.query('INSERT INTO client_cards VALUES($1,$2,$3,$4)',[card,actor,version,stage])
    await a.query('INSERT INTO client_invitations VALUES($1,$2,now(),NULL)',[invite,card])
    await a.query('INSERT INTO client_memberships(card_id,invitation_id) VALUES($1,$2)',[card,invite])
    const pid=(await b.query('SELECT pg_backend_pid() pid')).rows[0].pid
    await a.query('BEGIN ISOLATION LEVEL READ COMMITTED');await b.query('BEGIN ISOLATION LEVEL READ COMMITTED')
    await b.query("SET LOCAL lock_timeout='5s'")
    const input=external();if(input.source.kind!=='EXTERNAL')throw new Error('Expected external fixture');input.source.url='https://example.org/'+name
    const first=await assignmentService(a).create(actor,card,input);assert.equal(first.created,true)
    const next=assignmentService(b).create(actor,card,input);pending=next;void next.catch(()=>undefined)
    let blocked=false
    for(let i=0;i<60;i++){
      await a.query('SELECT pg_stat_clear_snapshot()')
      const wait=(await a.query('SELECT wait_event_type FROM pg_stat_activity WHERE pid=$1',[pid])).rows[0]
      if(wait?.wait_event_type==='Lock'){blocked=true;break}
      await new Promise(resolve=>setTimeout(resolve,50))
    }
    assert.equal(blocked,true,'Second request must wait on card row lock')
    await a.query('COMMIT')
    const replay=await next;pending=undefined;assert.equal(replay.created,false);assert.equal(replay.assignment.id,first.assignment.id)
    await b.query('COMMIT')
    assert.equal((await a.query('SELECT count(*)::int n FROM client_test_assignments')).rows[0].n,1)
    await b.query('BEGIN')
    await assert.rejects(assignmentService(b).create(actor,card,{...input,schedule:{...input.schedule,earlyOpeningDays:1}}),{message:'ASSIGNMENT_CONFLICT'})
    await b.query('ROLLBACK')
  }finally{
    await a.query('ROLLBACK');if(pending)await pending.catch(()=>undefined);await b.query('ROLLBACK')
    await a.query('RESET search_path');await b.query('RESET search_path')
    if(created){
      assert.match(name,/^assignment_race_[a-f0-9]{32}$/)
      const tables=(await a.query('SELECT tablename FROM pg_tables WHERE schemaname=$1',[name])).rows.map(r=>r.tablename)
      assert.ok(tables.every(t=>['users','protocol_stages','client_cards','client_invitations','client_memberships','test_templates','test_template_versions','client_test_assignments','client_test_occurrences','client_test_attempts','client_test_occurrence_decisions','client_external_results','client_test_assignment_finishes','external_catalog_blocked_urls'].includes(t)))
      await a.query('DROP SCHEMA "'+name+'" CASCADE')
      assert.equal((await a.query('SELECT to_regnamespace($1) schema',[name])).rows[0].schema,null)
    }
    a.release();b.release()
  }
})
