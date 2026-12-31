import assert from 'node:assert/strict'
import {randomUUID,randomBytes,createHash} from 'node:crypto'
import {test,after} from 'node:test'
import {pool} from '../src/db/pool.js'
import type {PoolClient} from 'pg'
import {externalService} from '../src/modules/external-results/external.service.js'
import {newSessionToken,hashSessionToken} from '../src/modules/auth/session.js'
after(async()=>{await pool.end()})
async function guard(db:PoolClient){
  assert.equal(process.env.NODE_ENV,'test');const u=new URL(process.env.DATABASE_URL??'')
  assert.equal(u.pathname,'/phychology_flow_test');assert.equal(u.username,'flow_test_app');assert.equal(u.port,'5432');assert.ok(['localhost','127.0.0.1','[::1]'].includes(u.hostname));assert.equal(u.search,'');assert.equal(u.hash,'')
  const t=(await db.query('SELECT current_database() db,current_user role,host(inet_server_addr()) address,inet_server_port() port')).rows[0]
  assert.equal(t.db,'phychology_flow_test');assert.equal(t.role,'flow_test_app');assert.equal(t.port,5432);assert.ok(['::1','127.0.0.1'].includes(t.address))
}
test('actual owner/client contention writes one external completion and one correction per revision',async()=>{
  const a=await pool.connect(),b=await pool.connect(),schema='external_race_'+randomUUID().replaceAll('-','')
  const allowed=['users','psychologist_settings','auth_sessions','client_accounts','client_sessions','client_cards','client_memberships','client_invitations','protocol_versions','protocol_stages',
    'client_test_assignments','client_test_occurrences','external_methods','external_method_versions','client_external_results','client_external_result_corrections','client_test_assignment_finishes']
  let created=false,pending:Promise<unknown>|undefined
  try{
    await guard(a);await guard(b);assert.match(schema,/^external_race_[a-f0-9]{32}$/)
    await a.query('CREATE SCHEMA "'+schema+'"');created=true
    await a.query('SET search_path TO "'+schema+'"');await b.query('SET search_path TO "'+schema+'"')
    await a.query(`CREATE TABLE users(id uuid PRIMARY KEY,role text,display_name text DEFAULT 'Synthetic',email_normalized text DEFAULT 'synthetic@example.test',password_hash text DEFAULT 'Synthetic');
      CREATE TABLE auth_sessions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid,token_hash text,revoked_at timestamptz,expires_at timestamptz,created_at timestamptz DEFAULT now());
      CREATE TABLE client_accounts(id uuid PRIMARY KEY,login text,password_hash text,recovery_hash text,credential_version int);
      CREATE TABLE client_sessions(id uuid PRIMARY KEY,client_id uuid,credential_version int,token_hash bytea,expires_at timestamptz,revoked_at timestamptz);
      CREATE TABLE client_cards(id uuid PRIMARY KEY,owner_psychologist_id uuid,protocol_version_id uuid,stage_id uuid);
      CREATE TABLE client_memberships(id uuid PRIMARY KEY,card_id uuid,client_id uuid,invitation_id uuid);
      CREATE TABLE client_invitations(id uuid PRIMARY KEY,card_id uuid,consumed_at timestamptz,revoked_at timestamptz);
      CREATE TABLE protocol_versions(id uuid PRIMARY KEY,title text);
      CREATE TABLE protocol_stages(version_id uuid,id uuid,title text,PRIMARY KEY(version_id,id));
      CREATE TABLE client_test_assignment_finishes(assignment_id uuid PRIMARY KEY,finished_at timestamptz);
      CREATE TABLE client_test_assignments(id uuid PRIMARY KEY,card_id uuid,owner_psychologist_id uuid,kind text,schedule_mode text,
        opens_on date,time_zone text,protocol_version_id uuid,stage_id uuid,test_version_id uuid,result_visibility text);
      CREATE TABLE client_test_occurrences(id uuid PRIMARY KEY,assignment_id uuid,slot_no integer,UNIQUE(id,assignment_id,slot_no));`)
    const migrationPath='../migrations/1797682128560_create-external-method-results.mjs'
    const migration=await import(migrationPath) as {up(pgm:{sql(s:string):void}):void};let sql='';migration.up({sql(value){sql=value}});assert.ok(sql);await a.query(sql)
    const lockMigration=await import('../migrations/1797682128563_create-psychologist-session-lock.mjs' as string) as {up(pgm:{sql(s:string):void}):void};let lockSql='';lockMigration.up({sql(value){lockSql=value}});await a.query(lockSql)
    const familyMigration=await import('../migrations/1797682128564_create-psychologist-session-family.mjs' as string) as {up(pgm:{sql(s:string):void}):void};let familySql='';familyMigration.up({sql(value){familySql=value}});await a.query(familySql)
    const owner=randomUUID(),client=randomUUID(),card=randomUUID(),membership=randomUUID(),invitation=randomUUID(),protocol=randomUUID(),stage=randomUUID(),assignment=randomUUID(),occurrence=randomUUID()
    const ownerToken=newSessionToken(),token=randomBytes(32).toString('base64url')
    const tokenHash=createHash('sha256').update('client-session-v1\0').update(Buffer.from(token,'base64url')).digest()
    await a.query("INSERT INTO users(id,role) VALUES($1,'PSYCHOLOGIST')",[owner])
    await a.query("INSERT INTO auth_sessions(user_id,token_hash,revoked_at,expires_at) VALUES($1,$2,NULL,now()+interval '1 hour')",[owner,hashSessionToken(ownerToken)])
    await a.query("INSERT INTO client_accounts VALUES($1,'CL-0000000000000000','Synthetic','Synthetic',1)",[client])
    await a.query("INSERT INTO client_sessions VALUES($1,$2,1,$3,now()+interval '1 hour',NULL)",[randomUUID(),client,tokenHash])
    await a.query("INSERT INTO protocol_versions VALUES($1,'Synthetic protocol')",[protocol])
    await a.query("INSERT INTO protocol_stages VALUES($1,$2,'Synthetic stage')",[protocol,stage])
    await a.query('INSERT INTO client_cards VALUES($1,$2,$3,$4)',[card,owner,protocol,stage])
    await a.query('INSERT INTO client_invitations VALUES($1,$2,now(),NULL)',[invitation,card])
    await a.query('INSERT INTO client_memberships VALUES($1,$2,$3,$4)',[membership,card,client,invitation])
    const methodInput={clientRequestId:randomUUID(),title:'Synthetic external',fields:[{label:'Quantity',min:'0.00',max:'10.00'}]}
    const methodCreate=await externalService(a).createMethod(ownerToken,owner,methodInput),method=methodCreate.method
    assert.equal(methodCreate.created,true)
    const methodReplay=await externalService(b).createMethod(ownerToken,owner,methodInput);assert.equal(methodReplay.created,false);assert.deepEqual(methodReplay.method,method)
    await assert.rejects(externalService(b).createMethod(ownerToken,owner,{...methodInput,title:'Different'}),{message:'VERSION_CONFLICT'})
    await a.query("INSERT INTO client_test_assignments(id,card_id,owner_psychologist_id,kind,schedule_mode,opens_on,time_zone,protocol_version_id,stage_id,external_method_version_id) VALUES($1,$2,$3,'EXTERNAL','single','2020-01-01','UTC',$4,$5,$6)",[assignment,card,owner,protocol,stage,method.versionId])
    await a.query('INSERT INTO client_test_occurrences VALUES($1,$2,1)',[occurrence,assignment])
    const input={clientRequestId:randomUUID(),date:'2020-01-01',values:[{fieldId:method.fields[0].id,value:'0.00'}]}
    const pid=(await b.query('SELECT pg_backend_pid() pid')).rows[0].pid
    async function waitBlocked(){let blocked=false;for(let i=0;i<100;i++){
      await a.query('SELECT pg_stat_clear_snapshot()')
      if((await a.query('SELECT wait_event_type FROM pg_stat_activity WHERE pid=$1',[pid])).rows[0]?.wait_event_type==='Lock'){blocked=true;break}
      await new Promise(resolve=>setTimeout(resolve,30))
    }assert.ok(blocked)}
    await a.query('BEGIN');await b.query('BEGIN');await b.query("SET LOCAL lock_timeout='5s'")
    const first=await externalService(a).createClient(token,client,membership,assignment,input)
    const competitor=externalService(b).createPsych(ownerToken,owner,card,assignment,{...input,clientRequestId:randomUUID()});pending=competitor;void competitor.catch(()=>undefined)
    await waitBlocked();await a.query('COMMIT');await assert.rejects(competitor,{message:'EXTERNAL_RESULT_CONFLICT'});pending=undefined;await b.query('ROLLBACK')
    assert.equal((await a.query('SELECT count(*)::int n FROM client_external_results')).rows[0].n,1)
    assert.equal((await externalService(a).getPsych(ownerToken,owner,card,assignment)).record?.authorRole,'CLIENT')
    const correction={clientRequestId:randomUUID(),expectedRevision:1,values:[{fieldId:method.fields[0].id,value:'2.00'}]}
    await a.query('BEGIN');await b.query('BEGIN');await b.query("SET LOCAL lock_timeout='5s'")
    const corrected=await externalService(a).correctPsych(ownerToken,owner,card,assignment,correction)
    const stale=externalService(b).correctClient(token,client,membership,assignment,{...correction,clientRequestId:randomUUID()});pending=stale;void stale.catch(()=>undefined)
    await waitBlocked();await a.query('COMMIT');await assert.rejects(stale,{message:'EXTERNAL_RESULT_CONFLICT'});pending=undefined;await b.query('ROLLBACK')
    assert.equal(corrected.record.recordId,first.record.recordId)
    assert.equal((await a.query('SELECT count(*)::int n FROM client_external_result_corrections')).rows[0].n,1)
    await a.query('BEGIN');const replay=await externalService(a).correctPsych(ownerToken,owner,card,assignment,correction);assert.deepEqual(replay,corrected);await a.query('COMMIT')
  }finally{
    try{await a.query('ROLLBACK');await pending?.catch(()=>undefined);await b.query('ROLLBACK')
      if(created){await guard(a);const tables=(await a.query('SELECT tablename FROM pg_tables WHERE schemaname=$1',[schema])).rows.map(r=>r.tablename)
        assert.ok(tables.every(name=>allowed.includes(name)));await a.query('DROP SCHEMA "'+schema+'" CASCADE')
        assert.equal((await a.query('SELECT to_regnamespace($1) schema',[schema])).rows[0].schema,null)}
    }finally{a.release();b.release()}
  }
})