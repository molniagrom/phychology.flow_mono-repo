import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {readdirSync} from 'node:fs'
import {test,after} from 'node:test'
import type {PoolClient} from 'pg'
import {pool} from '../src/db/pool.js'
import {protocolRepository} from '../src/modules/protocols/protocol.repository.js'
import {testTemplateRepository} from '../src/modules/test-templates/test-template.repository.js'
import {clientCardRepository} from '../src/modules/client-cards/client-card.repository.js'
import {clientIdentityRepository} from '../src/modules/client-identity/client-identity.repository.js'
import {assignmentService} from '../src/modules/test-assignments/assignment.service.js'
import {attemptService} from '../src/modules/test-attempts/attempt.service.js'
import {intakeService} from '../src/modules/intake/intake.service.js'
import {stageTransitionService} from '../src/modules/client-cards/stage-transition.service.js'
import {newSessionToken,hashSessionToken} from '../src/modules/auth/session.js'
import {addCalendarDays} from '../src/modules/therapy-domain/series-schedule.js'
import type {AssignmentInput} from '../src/modules/test-assignments/assignment.schemas.js'
after(async()=>{await pool.end()})
async function guard(db:PoolClient){
  assert.equal(process.env.NODE_ENV,'test');const u=new URL(process.env.DATABASE_URL??'')
  assert.equal(u.pathname,'/phychology_flow_test');assert.equal(u.username,'flow_test_app');assert.equal(u.port,'5432');assert.ok(['localhost','127.0.0.1','[::1]'].includes(u.hostname));assert.equal(u.search,'');assert.equal(u.hash,'')
  const t=(await db.query('SELECT current_database() db,current_user role,host(inet_server_addr()) address,inet_server_port() port')).rows[0]
  assert.equal(t.db,'phychology_flow_test');assert.equal(t.role,'flow_test_app');assert.equal(t.port,5432);assert.ok(['127.0.0.1','::1'].includes(t.address))
}
test('direct decision/attempt races wait for committed explicit closure and reject; no future occurrence or orphan closure',async()=>{
  const a=await pool.connect(),b=await pool.connect(),c=await pool.connect(),d=await pool.connect(),schema='stage_finish_race_'+randomUUID().replaceAll('-','')
  const expectedTables=new Set(['client_intakes','client_test_continuations','users','auth_sessions','psychologist_settings','admin_accounts','admin_sessions','audit_logs','protocol_templates','protocol_versions','protocol_stages','test_templates','test_template_versions','test_template_drafts','external_test_links','client_cards','client_invitations','client_accounts','client_login_reservations','client_memberships','client_sessions','client_invitation_setups','client_credential_throttles','client_test_assignments','client_test_attempts','client_test_occurrences','client_test_occurrence_decisions','client_test_results','client_test_result_releases','client_historical_results','client_historical_result_releases','external_methods','external_method_versions','client_external_results','client_external_result_corrections','client_external_historical_results','client_external_historical_result_releases','client_history_import_batches','client_history_import_items','client_card_stage_transitions','client_test_attempt_completion_context','psychologist_stage_recommendations','client_stage_transition_confirmations','client_test_assignment_finishes','external_catalog_tests','external_catalog_test_versions','external_catalog_test_drafts','external_catalog_blocked_urls','external_catalog_mutation_receipts','psychologist_saved_tests','test_template_import_receipts','client_test_bundle_receipts'])
  let created=false,waiting:Promise<unknown>[]=[]
  try{
    for(const db of [a,b,c,d])await guard(db)
    assert.match(schema,/^stage_finish_race_[a-f0-9]{32}$/);await a.query('CREATE SCHEMA "'+schema+'"');created=true
    for(const db of [a,b,c,d]){await db.query('SET search_path TO "'+schema+'"');assert.equal((await db.query('SELECT current_schema() schema')).rows[0].schema,schema)}
    const files=readdirSync('migrations').filter(f=>f.endsWith('.mjs')).sort();assert.equal(files.length,30)
    for(const file of files){
      const migration=await import('../migrations/'+file) as {up(pgm:{sql(s:string):void}):void}
      const statements:string[]=[];migration.up({sql(s){statements.push(s)}})
      assert.ok(statements.length);for(const sql of statements)await a.query(sql)
    }
    const owner={role:'PSYCHOLOGIST' as const,id:randomUUID()},ownerToken=newSessionToken()
    await a.query("INSERT INTO users(id,email_normalized,display_name,password_hash) VALUES($1,$2,'Synthetic owner','Synthetic')",[owner.id,'stage-race-'+owner.id+'@example.test'])
    await a.query("INSERT INTO auth_sessions(id,user_id,token_hash,expires_at) VALUES($1,$2,$3,now()+interval '1 hour')",[randomUUID(),owner.id,hashSessionToken(ownerToken)])
    await a.query('BEGIN')
    const protocol=await protocolRepository(a).createPublishedProtocol(owner,{title:'Synthetic stages',stageTitles:['Initial','Next']})
    const initial=await clientCardRepository(a).create(owner.id,{protocolVersionId:protocol.versionId,stageId:protocol.stages[0]!.id,clientRequestId:randomUUID()})
    const invite=new URL(initial.credentials.link).hash.slice(1),identity=clientIdentityRepository(a),setup=await identity.prepare(invite,initial.credentials.code);assert.ok(!('failure' in setup))
    const accepted=await identity.acceptNew(invite,{code:initial.credentials.code,setupToken:setup.setupToken,pseudonym:'Synthetic alias',password:'Synthetic passphrase for test'});assert.ok(!('failure' in accepted))
    const card=initial.card.id,membership=accepted.data.memberships[0]!.id,clientId=accepted.data.client.id,token=accepted.token
    const repo=testTemplateRepository(a),draft=await repo.createBlankDraft(owner)
    const saved=await repo.saveDraft(owner,draft.templateId,{expectedRevision:draft.revision,expectedBaseVersionId:draft.baseVersionId,title:'Synthetic test',author:'',instructions:'',questions:[{id:randomUUID(),type:'TEXT',prompt:'Neutral',required:false}]})
    const version=await repo.publishDraft(owner,saved.templateId,saved.revision,saved.baseVersionId)
    const today=(await a.query("SELECT to_char((clock_timestamp() AT TIME ZONE 'UTC')::date,'YYYY-MM-DD') date")).rows[0].date
    const input:AssignmentInput={clientRequestId:randomUUID(),schedule:{mode:'calendar',total:3,firstDate:addCalendarDays(today,-7),timeZone:'UTC',earlyOpeningDays:0,intervalDays:7,missedPolicy:'continue'},source:{kind:'BUILT_IN',versionId:version.versionId,resultVisibility:'FULL'}}
    const assignment=(await assignmentService(a).create(owner.id,card,input)).assignment
    const series=await assignmentService(a).listPsychOccurrences(owner.id,card,assignment.id)
    const current=series.items[1]!,miss=series.items[0]!
    assert.equal(miss.status,'MISSED');assert.equal(current.status,'AVAILABLE')
    const attempt=await attemptService(a).start(token,clientId,membership,assignment.id,current.id)
    await a.query('COMMIT')
    const fresh={...input,clientRequestId:randomUUID()}
    const plan={expectedStageRevision:1,targetStageId:protocol.stages[1]!.id,expectedRecommendationsRevision:0,items:[fresh]}
    await a.query('BEGIN');const service=stageTransitionService(a).recommendations
    const preview=await service.previewPlan(ownerToken,owner.id,card,plan)
    const confirmed=await service.confirmPlan(ownerToken,owner.id,card,{...plan,clientRequestId:randomUUID(),previewHash:preview.previewHash,resolutions:[{itemRequestId:fresh.clientRequestId,action:'FINISH_AND_NEW',assignmentIds:[assignment.id]}]})
    assert.deepEqual(confirmed.finishedAssignmentIds,[assignment.id])
    await b.query('BEGIN');await c.query('BEGIN');await d.query('BEGIN')
    const p1=b.query("UPDATE client_test_attempts SET status='SUBMITTED',revision=2 WHERE id=$1",[attempt.attempt.id])
    const p2=c.query(`INSERT INTO client_test_occurrence_decisions(id,assignment_id,occurrence_id,owner_psychologist_id,client_request_id,revision,kind,previous_planned_date,previous_opens_on)
      VALUES($1,$2,$3,$4,$5,1,'CANCEL',$6::date,$7::date)`,[randomUUID(),assignment.id,miss.id,owner.id,randomUUID(),miss.plannedDate,miss.opensOn])
    const p3=(async()=>{await assignmentService(d).authorizePsych(ownerToken,owner.id);return assignmentService(d).decideOccurrence(owner.id,card,assignment.id,miss.id,{kind:'CANCEL',expectedRevision:0,clientRequestId:randomUUID()})})()
    waiting=[p1,p2,p3];for(const p of waiting)void p.catch(()=>undefined)
    const pids=[(b as unknown as {processID:number}).processID,(c as unknown as {processID:number}).processID,(d as unknown as {processID:number}).processID]
    let blocked=false
    for(let i=0;i<80;i++){
      await a.query('SELECT pg_stat_clear_snapshot()')
      const rows=(await a.query('SELECT wait_event_type FROM pg_stat_activity WHERE pid=ANY($1::integer[])',[pids])).rows
      if(rows.length===3&&rows.every(r=>r.wait_event_type==='Lock')){blocked=true;break}
      await new Promise(resolve=>setTimeout(resolve,25))
    }
    assert.ok(blocked,'both direct writes and scoped API decision must wait on shared card/assignment lock')
    await a.query('COMMIT')
    await assert.rejects(p1,{code:'23514',message:'Assignment finished'});await assert.rejects(p2,{code:'23514',message:'Assignment finished'});await assert.rejects(p3,{code:'ASSIGNMENT_FINISHED'})
    waiting=[];await b.query('ROLLBACK');await c.query('ROLLBACK');await d.query('ROLLBACK')
    assert.equal((await a.query('SELECT status FROM client_test_attempts WHERE id=$1',[attempt.attempt.id])).rows[0].status,'DRAFT')
    assert.equal((await a.query('SELECT count(*)::int n FROM client_test_occurrence_decisions WHERE assignment_id=$1',[assignment.id])).rows[0].n,0)
    await assert.rejects(a.query('INSERT INTO client_test_occurrences(assignment_id,slot_no,planned_date,opens_on) VALUES($1,4,$2::date,$2::date)',[assignment.id,today]),{code:'23514',message:'Assignment finished'})
    await assert.rejects(attemptService(a).submit(token,clientId,membership,assignment.id,1,current.id),{code:'NOT_FOUND'})
    // An orphan finish must be rejected at COMMIT even for privileged SQL.
    await a.query('BEGIN')
    const newAssignment=confirmed.createdAssignmentIds[0]!
    await a.query('INSERT INTO client_test_assignment_finishes(assignment_id,transition_id) VALUES($1,$2)',[newAssignment,confirmed.transition.id])
    await assert.rejects(a.query('COMMIT'),{code:'23514',message:'Assignment finish requires confirmation receipt'})
    assert.equal((await a.query('SELECT count(*)::int n FROM client_test_assignment_finishes WHERE assignment_id=$1',[newAssignment])).rows[0].n,0)
    // Intake uses the same real actor/membership but no assignment rows.
    const answers={q1:'\u00a0Synthetic\u202f',q2:0,q3:100,q4:'NOT_APPLICABLE' as const,q5:'NOT_APPLICABLE' as const,q6:0,q7:'\u3000Neutral\u200a',q8:[' One ','\u1680Two\u2028','Three'] as [string,string,string]}
    const intakeDraft=await intakeService(a).patch(token,clientId,membership,{schemaVersion:1,expectedRevision:0,position:8,answers})
    assert.equal(intakeDraft.revision,1)
    await assert.rejects(a.query("UPDATE client_intakes SET revision=2,answers=jsonb_set(answers,'{q5}','0'::jsonb) WHERE membership_id=$1",[membership]),{code:'23514'})
    await assert.rejects(a.query("UPDATE client_intakes SET revision=2,status='SUBMITTED',answers=jsonb_set(canonical_intake_submission(answers),'{q2}','42'::jsonb) WHERE membership_id=$1",[membership]),{code:'23514'})
    assert.equal((await intakeService(a).psych(ownerToken,owner.id,card)).answers,null)
    await a.query('BEGIN');await b.query('BEGIN')
    const receipt=await intakeService(a).submit(token,clientId,membership,1)
    assert.equal(receipt.answers.q1,'Synthetic');assert.equal(receipt.answers.q7,'Neutral');assert.deepEqual(receipt.answers.q8,['One','Two','Three'])
    const concurrent=intakeService(b).patch(token,clientId,membership,{schemaVersion:1,expectedRevision:1,position:1,answers});waiting=[concurrent];void concurrent.catch(()=>undefined)
    let intakeBlocked=false
    for(let i=0;i<80;i++){
      await a.query('SELECT pg_stat_clear_snapshot()')
      const row=(await a.query('SELECT wait_event_type FROM pg_stat_activity WHERE pid=$1',[pids[0]])).rows[0]
      if(row?.wait_event_type==='Lock'){intakeBlocked=true;break}
      await new Promise(resolve=>setTimeout(resolve,25))
    }
    assert.ok(intakeBlocked);await a.query('COMMIT');await assert.rejects(concurrent,{code:'INTAKE_CONFLICT'});waiting=[];await b.query('ROLLBACK')
    await b.query('BEGIN');assert.deepEqual(await intakeService(b).submit(token,clientId,membership,1),receipt);await b.query('COMMIT')
    assert.deepEqual((await intakeService(a).psych(ownerToken,owner.id,card)).answers,receipt.answers)
  }finally{
    await a.query('ROLLBACK');for(const p of waiting)await p.catch(()=>undefined);await b.query('ROLLBACK');await c.query('ROLLBACK');await d.query('ROLLBACK')
    for(const db of [a,b,c,d])await db.query('RESET search_path')
    if(created){
      assert.match(schema,/^stage_finish_race_[a-f0-9]{32}$/)
      const names=(await a.query('SELECT tablename FROM pg_tables WHERE schemaname=$1',[schema])).rows.map(r=>r.tablename)
      assert.ok(names.every(t=>expectedTables.has(t)), 'unexpected table in disposable schema')
      await a.query('DROP SCHEMA "'+schema+'" CASCADE');assert.equal((await a.query('SELECT to_regnamespace($1) schema',[schema])).rows[0].schema,null)
    }
    a.release();b.release();c.release();d.release()
  }
})
