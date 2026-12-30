import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {test,after} from 'node:test'
import {pool} from '../src/db/pool.js'
import type {PoolClient} from 'pg'
import {manualHistoryService} from '../src/modules/test-history/manual-history.service.js'
import type {HistoricalCreate} from '../src/modules/test-history/manual-history.schemas.js'
after(async()=>{await pool.end()})
async function guard(db:PoolClient){
  assert.equal(process.env.NODE_ENV,'test')
  const u=new URL(process.env.DATABASE_URL??'')
  assert.equal(u.pathname,'/phychology_flow_test');assert.equal(u.username,'flow_test_app');assert.equal(u.port,'5432')
  assert.ok(['localhost','127.0.0.1','[::1]'].includes(u.hostname));assert.equal(u.search,'');assert.equal(u.hash,'')
  const t=(await db.query('SELECT current_database() db,current_user role,host(inet_server_addr()) address,inet_server_port() port')).rows[0]
  assert.equal(t.db,'phychology_flow_test');assert.equal(t.role,'flow_test_app');assert.equal(t.port,5432);assert.ok(['::1','127.0.0.1'].includes(t.address))
}
test('historical result create and release serialize concurrent same-key requests in PostgreSQL',async()=>{
  const a=await pool.connect(),b=await pool.connect(),schema='historical_race_'+randomUUID().replaceAll('-','')
  const allowed=['users','client_cards','client_memberships','client_invitations','test_templates','test_template_versions','protocol_templates','protocol_versions','protocol_stages','client_historical_results','client_historical_result_releases']
  let created=false,pending:Promise<unknown>|undefined
  try{
    await guard(a);await guard(b)
    assert.match(schema,/^historical_race_[a-f0-9]{32}$/)
    await a.query('CREATE SCHEMA "'+schema+'"');created=true
    await a.query('SET search_path TO "'+schema+'"');await b.query('SET search_path TO "'+schema+'"')
    await a.query(`CREATE TABLE users(id uuid PRIMARY KEY);
      CREATE TABLE client_cards(id uuid PRIMARY KEY,owner_psychologist_id uuid);
      CREATE TABLE client_memberships(id uuid PRIMARY KEY,card_id uuid UNIQUE,invitation_id uuid);
      CREATE TABLE client_invitations(id uuid PRIMARY KEY,card_id uuid,consumed_at timestamptz,revoked_at timestamptz);
      CREATE TABLE test_templates(id uuid PRIMARY KEY,scope text,owner_psychologist_id uuid);
      CREATE TABLE test_template_versions(id uuid PRIMARY KEY,template_id uuid,version_number integer,title text,kind text,questions jsonb,scoring_plan jsonb);
      CREATE TABLE protocol_templates(id uuid PRIMARY KEY,scope text,owner_psychologist_id uuid);
      CREATE TABLE protocol_versions(id uuid PRIMARY KEY,template_id uuid,title text,published_at timestamptz);
      CREATE TABLE protocol_stages(version_id uuid,id uuid,title text,PRIMARY KEY(version_id,id));`)
    const migrationPath='../migrations/1797682128559_create-historical-results.mjs'
    const migration=await import(migrationPath) as {up(pgm:{sql(s:string):void}):void}
    let sql='';migration.up({sql(value){sql=value}});assert.ok(sql);await a.query(sql)
    const owner=randomUUID(),card=randomUUID(),invitation=randomUUID(),template=randomUUID(),version=randomUUID(),protocolTemplate=randomUUID(),protocol=randomUUID(),stage=randomUUID(),question=randomUUID(),scale=randomUUID()
    await a.query('INSERT INTO users VALUES($1)',[owner])
    await a.query('INSERT INTO client_cards VALUES($1,$2)',[card,owner])
    await a.query('INSERT INTO client_memberships VALUES($1,$2,$3)',[randomUUID(),card,invitation])
    await a.query('INSERT INTO client_invitations VALUES($1,$2,now(),NULL)',[invitation,card])
    await a.query("INSERT INTO test_templates VALUES($1,'PERSONAL',$2)",[template,owner])
    const plan={schemaVersion:1,templateVersionId:version,scales:[{id:scale,aggregation:'SUM',terms:[{questionId:question,kind:'NUMBER',reverse:false,coefficientMilli:1000,min:0,max:10}]}]}
    await a.query("INSERT INTO test_template_versions VALUES($1,$2,1,'Synthetic method','SCORED',$3::jsonb,$4::jsonb)",[version,template,JSON.stringify([{id:question,type:'NUMBER',prompt:'Quantity',required:false,min:0,max:10}]),JSON.stringify(plan)])
    await a.query("INSERT INTO protocol_templates VALUES($1,'PERSONAL',$2)",[protocolTemplate,owner])
    await a.query("INSERT INTO protocol_versions VALUES($1,$2,'Synthetic protocol',now())",[protocol,protocolTemplate])
    await a.query("INSERT INTO protocol_stages VALUES($1,$2,'Synthetic stage')",[protocol,stage])
    const input:HistoricalCreate={clientRequestId:randomUUID(),testVersionId:version,protocolVersionId:protocol,stageId:stage,date:'2020-01-01',timeZone:'UTC',visibility:'OWNER_ONLY',scales:[{scaleId:scale,value:'0.00'}]}
    const pid=(await b.query('SELECT pg_backend_pid() pid')).rows[0].pid
    async function waitBlocked(){let blocked=false;for(let tries=0;tries<100;tries++){
      if((await a.query('SELECT wait_event_type FROM pg_stat_activity WHERE pid=$1',[pid])).rows[0]?.wait_event_type==='Lock'){blocked=true;break}
      await new Promise(resolve=>setTimeout(resolve,20))
    }assert.ok(blocked)}
    await a.query('BEGIN');await b.query('BEGIN');await b.query("SET LOCAL lock_timeout='5s'")
    const first=await manualHistoryService(a).create(owner,card,input)
    const retry=manualHistoryService(b).create(owner,card,input);pending=retry;void retry.catch(()=>undefined)
    await waitBlocked();await a.query('COMMIT')
    const replay=await retry;pending=undefined;assert.equal(replay.created,false);assert.deepEqual(replay.record,first.record);await b.query('COMMIT')
    assert.equal((await a.query('SELECT count(*)::int n FROM client_historical_results')).rows[0].n,1)
    await a.query('BEGIN');await b.query('BEGIN');await b.query("SET LOCAL lock_timeout='5s'")
    const released=await manualHistoryService(a).release(owner,card,first.record.recordId)
    const repeated=manualHistoryService(b).release(owner,card,first.record.recordId);pending=repeated;void repeated.catch(()=>undefined)
    await waitBlocked();await a.query('COMMIT');assert.deepEqual(await repeated,released);pending=undefined;await b.query('COMMIT')
    assert.equal((await a.query('SELECT count(*)::int n FROM client_historical_result_releases')).rows[0].n,1)
    await assert.rejects(manualHistoryService(a).create(owner,card,{...input,date:'2020-01-02'}),{message:'HISTORY_CONFLICT'})
    await assert.rejects(a.query('UPDATE client_historical_results SET snapshot=snapshot'),{code:'23514'})
    await assert.rejects(a.query('UPDATE client_historical_result_releases SET released_at=released_at'),{code:'23514'})
  }finally{
    try{await a.query('ROLLBACK');await pending?.catch(()=>undefined);await b.query('ROLLBACK')
      if(created){
        await guard(a);const tables=(await a.query('SELECT tablename FROM pg_tables WHERE schemaname=$1',[schema])).rows.map(r=>r.tablename)
        assert.ok(tables.every(name=>allowed.includes(name)))
        await a.query('DROP SCHEMA "'+schema+'" CASCADE')
        assert.equal((await a.query('SELECT to_regnamespace($1) schema',[schema])).rows[0].schema,null)
      }
    }finally{a.release();b.release()}
  }
})