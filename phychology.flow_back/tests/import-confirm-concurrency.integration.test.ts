import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {test,after} from 'node:test'
import {pool} from '../src/db/pool.js'
import type {PoolClient} from 'pg'
import {importService} from '../src/modules/test-history/import.service.js'
import {externalHistoryService} from '../src/modules/test-history/external-history.service.js'
after(async()=>pool.end())
async function guard(db:PoolClient){
  assert.equal(process.env.NODE_ENV,'test');const u=new URL(process.env.DATABASE_URL??'')
  assert.equal(u.pathname,'/phychology_flow_test');assert.equal(u.username,'flow_test_app');assert.equal(u.port,'5432')
  assert.ok(['localhost','127.0.0.1','[::1]'].includes(u.hostname));assert.equal(u.search,'');assert.equal(u.hash,'')
  const t=(await db.query('SELECT current_database() db,current_user role,host(inet_server_addr()) address,inet_server_port() port')).rows[0]
  assert.equal(t.db,'phychology_flow_test');assert.equal(t.role,'flow_test_app');assert.equal(t.port,5432);assert.ok(['::1','127.0.0.1'].includes(t.address))
}
test('actual concurrent import replay and manual insertion serialize under card lock',async()=>{
  const a=await pool.connect(),b=await pool.connect(),schema='import_race_'+randomUUID().replaceAll('-','')
  const allowed=['users','client_cards','client_memberships','client_invitations','external_methods','external_method_versions','protocol_templates','protocol_versions','protocol_stages','test_templates','test_template_versions','client_test_assignments','client_external_results','client_historical_results','client_historical_result_releases','client_external_historical_results','client_external_historical_result_releases','client_history_import_batches','client_history_import_items']
  let created=false,pending:Promise<unknown>|undefined
  try{
    await guard(a);await guard(b);assert.match(schema,/^import_race_[a-f0-9]{32}$/)
    await a.query('CREATE SCHEMA "'+schema+'"');created=true
    await a.query('SET search_path TO "'+schema+'"');await b.query('SET search_path TO "'+schema+'"')
    await a.query(`CREATE TABLE users(id uuid PRIMARY KEY);
      CREATE TABLE client_cards(id uuid PRIMARY KEY,owner_psychologist_id uuid);
      CREATE TABLE client_memberships(id uuid PRIMARY KEY,card_id uuid UNIQUE,invitation_id uuid);
      CREATE TABLE client_invitations(id uuid PRIMARY KEY,card_id uuid,consumed_at timestamptz,revoked_at timestamptz);
      CREATE TABLE external_methods(id uuid PRIMARY KEY,owner_psychologist_id uuid);
      CREATE TABLE external_method_versions(id uuid PRIMARY KEY,method_id uuid,version_number integer,title text,fields jsonb);
      CREATE TABLE protocol_templates(id uuid PRIMARY KEY,scope text,owner_psychologist_id uuid);
      CREATE TABLE protocol_versions(id uuid PRIMARY KEY,template_id uuid,title text,published_at timestamptz);
      CREATE TABLE protocol_stages(version_id uuid,id uuid,title text,PRIMARY KEY(version_id,id));
      CREATE TABLE test_templates(id uuid PRIMARY KEY,scope text,owner_psychologist_id uuid);
      CREATE TABLE test_template_versions(id uuid PRIMARY KEY,template_id uuid,version_number integer,title text,kind text);
      CREATE TABLE client_test_assignments(id uuid PRIMARY KEY,card_id uuid,owner_psychologist_id uuid);
      CREATE TABLE client_external_results(assignment_id uuid,method_version_id uuid,protocol_version_id uuid,stage_id uuid,actual_date date);`)
    for(const path of ['../migrations/1797682128559_create-historical-results.mjs','../migrations/1797682128561_create-external-historical-results.mjs','../migrations/1797682128562_create-history-import-batches.mjs']){
      const migration=await import(path) as {up(pgm:{sql(s:string):void}):void};let sql='';migration.up({sql(value){sql=value}});assert.ok(sql);await a.query(sql)
    }
    const owner=randomUUID(),card=randomUUID(),invitation=randomUUID(),method=randomUUID(),version=randomUUID(),protocolTemplate=randomUUID(),protocol=randomUUID(),stage=randomUUID(),field=randomUUID()
    await a.query('INSERT INTO users VALUES($1)',[owner]);await a.query('INSERT INTO client_cards VALUES($1,$2)',[card,owner])
    await a.query('INSERT INTO client_memberships VALUES($1,$2,$3)',[randomUUID(),card,invitation]);await a.query('INSERT INTO client_invitations VALUES($1,$2,now(),NULL)',[invitation,card])
    await a.query('INSERT INTO external_methods VALUES($1,$2)',[method,owner])
    await a.query("INSERT INTO external_method_versions VALUES($1,$2,1,'Synthetic method',$3::jsonb)",[version,method,JSON.stringify([{id:field,label:'Quantity',min:'0.00',max:'10.00'}])])
    await a.query("INSERT INTO protocol_templates VALUES($1,'PERSONAL',$2)",[protocolTemplate,owner])
    await a.query("INSERT INTO protocol_versions VALUES($1,$2,'Synthetic protocol',now())",[protocol,protocolTemplate]);await a.query("INSERT INTO protocol_stages VALUES($1,$2,'Synthetic stage')",[protocol,stage])
    const row={rowNumber:2,source:'EXTERNAL',versionId:version,protocolVersionId:protocol,stageId:stage,date:'2020-01-01',timeZone:'UTC',visibility:'OWNER_ONLY',scores:['0']}
    const preview=await importService(a).preview(owner,card,[row]);assert.ok(preview.previewHash)
    const input={batchRequestId:randomUUID(),expectedPreviewHash:preview.previewHash,acknowledgeDuplicates:false,rows:[row]}
    const pid=(await b.query('SELECT pg_backend_pid() pid')).rows[0].pid
    async function waitBlocked(){let blocked=false;for(let i=0;i<100;i++){
      await a.query('SELECT pg_stat_clear_snapshot()')
      if((await a.query('SELECT wait_event_type FROM pg_stat_activity WHERE pid=$1',[pid])).rows[0]?.wait_event_type==='Lock'){blocked=true;break}
      await new Promise(resolve=>setTimeout(resolve,20))
    }assert.ok(blocked)}
    async function begin(){await a.query('BEGIN');await b.query('BEGIN');await b.query("SET LOCAL lock_timeout='5s'")}
    await begin()
    const first=await importService(a).confirm(owner,card,input)
    const retry=importService(b).confirm(owner,card,input);pending=retry;void retry.catch(()=>undefined)
    await waitBlocked();await a.query('COMMIT')
    const replay=await retry;pending=undefined;assert.equal(replay.created,false);assert.deepEqual(replay.receipt,first.receipt);await b.query('COMMIT')
    assert.equal((await a.query('SELECT count(*)::int n FROM client_external_historical_results')).rows[0].n,1)
    const next={...row,date:'2020-01-02'}
    const nextPreview=await importService(a).preview(owner,card,[next]);assert.ok(nextPreview.previewHash)
    const nextInput={...input,batchRequestId:randomUUID(),expectedPreviewHash:nextPreview.previewHash,rows:[next]}
    await begin()
    await importService(a).confirm(owner,card,nextInput)
    const competing=importService(b).confirm(owner,card,{...nextInput,batchRequestId:randomUUID()});pending=competing;void competing.catch(()=>undefined)
    await waitBlocked();await a.query('COMMIT');await assert.rejects(competing,{message:'IMPORT_PREVIEW_CHANGED'});pending=undefined;await b.query('ROLLBACK')
    const third={...row,date:'2020-01-03'},thirdPreview=await importService(a).preview(owner,card,[third]);assert.ok(thirdPreview.previewHash)
    await begin()
    await externalHistoryService(a).create(owner,card,{clientRequestId:randomUUID(),methodVersionId:version,protocolVersionId:protocol,stageId:stage,date:third.date,timeZone:'UTC',visibility:'OWNER_ONLY',values:[{fieldId:field,value:'0.00'}]})
    const stale=importService(b).confirm(owner,card,{...input,batchRequestId:randomUUID(),expectedPreviewHash:thirdPreview.previewHash,rows:[third]});pending=stale;void stale.catch(()=>undefined)
    await waitBlocked();await a.query('COMMIT');await assert.rejects(stale,{message:'IMPORT_PREVIEW_CHANGED'});pending=undefined;await b.query('ROLLBACK')
    assert.equal((await a.query('SELECT count(*)::int n FROM client_external_historical_results')).rows[0].n,3)
    assert.equal((await a.query('SELECT count(*)::int n FROM client_history_import_batches')).rows[0].n,2)
    assert.equal((await a.query('SELECT count(*)::int n FROM client_history_import_items')).rows[0].n,2)
    await a.query('BEGIN');await a.query('INSERT INTO client_history_import_batches(id,card_id,owner_psychologist_id,batch_request_id,request_digest,inserted_count) VALUES($1,$2,$3,$4,$5,1)',[randomUUID(),card,owner,randomUUID(),'0'.repeat(64)])
    await assert.rejects(a.query('COMMIT'),{code:'23514'});await a.query('ROLLBACK')
  }finally{
    try{await a.query('ROLLBACK');await pending?.catch(()=>undefined);await b.query('ROLLBACK')
      if(created){await guard(a);const tables=(await a.query('SELECT tablename FROM pg_tables WHERE schemaname=$1',[schema])).rows.map(r=>r.tablename)
      assert.ok(tables.every(name=>allowed.includes(name)));await a.query('DROP SCHEMA "'+schema+'" CASCADE');assert.equal((await a.query('SELECT to_regnamespace($1) schema',[schema])).rows[0].schema,null)}
    }finally{a.release();b.release()}
  }
})
