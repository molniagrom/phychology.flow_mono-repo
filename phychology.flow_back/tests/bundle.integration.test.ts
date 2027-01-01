import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {readdirSync} from 'node:fs'
import {createServer,type Server} from 'node:http'
import {test} from 'node:test'
import {Client} from 'pg'
import {hashSessionToken,newSessionToken} from '../src/modules/auth/session.js'
const origin=process.env.APP_ORIGIN??''
test('actual HTTP atomic bundle, exact receipt replay, stale stage and rollback',async()=>{
  assert.equal(process.env.NODE_ENV,'test')
  const u=new URL(process.env.DATABASE_URL??'');assert.equal(u.pathname,'/phychology_flow_test');assert.equal(u.username,'flow_test_app');assert.equal(u.port,'5432');assert.ok(['localhost','127.0.0.1','[::1]'].includes(u.hostname));assert.equal(u.search,'');assert.equal(u.hash,'')
  const db=new Client({connectionString:process.env.DATABASE_URL});await db.connect()
  const schema='bundle_race_'+randomUUID().replaceAll('-',''),previousOptions=process.env.PGOPTIONS
  let created=false,server:Server|undefined,closePools:(()=>Promise<unknown>)|undefined
  const expectedTables=new Set<string>()
  try{
    const target=(await db.query('SELECT current_database() db,current_user role,host(inet_server_addr()) ip,inet_server_port() port')).rows[0]
    assert.equal(target.db,'phychology_flow_test');assert.equal(target.role,'flow_test_app');assert.ok(['127.0.0.1','::1'].includes(target.ip));assert.equal(target.port,5432)
    assert.match(schema,/^bundle_race_[a-f0-9]{32}$/);await db.query('CREATE SCHEMA "'+schema+'"');created=true
    await db.query('SET search_path TO "'+schema+'"')
    const files=readdirSync('migrations').filter(f=>f.endsWith('.mjs')).sort().slice(0,30);assert.equal(files.length,30);assert.match(files[29]!,/create-client-test-bundle-receipts/)
    for(const file of files){const m=await import('../migrations/'+file) as {up(pgm:{sql(s:string):void}):void};const sql:string[]=[];m.up({sql(value){sql.push(value)}});for(const statement of sql)await db.query(statement)}
    for(const row of (await db.query('SELECT tablename FROM pg_tables WHERE schemaname=$1',[schema])).rows)expectedTables.add(row.tablename)
    assert.ok(expectedTables.has('client_test_bundle_receipts')&&expectedTables.has('client_intakes'))
    process.env.PGOPTIONS='-c search_path='+schema
    const {createApp}=await import('../src/app.js'),{pool}=await import('../src/db/pool.js'),{auditPool,auditService}=await import('../src/modules/audit/audit.service.js')
    closePools=async()=>{await auditService.flush();await Promise.all([pool.end(),auditPool.end()])}
    for(const p of [pool,auditPool]){const row=(await p.query('SELECT current_schema() schema,current_database() db,current_user role')).rows[0];assert.deepEqual(row,{schema,db:'phychology_flow_test',role:'flow_test_app'})}
    const adminId=randomUUID(),adminToken=newSessionToken(),ownerId=randomUUID(),ownerToken=newSessionToken(),otherId=randomUUID(),otherToken=newSessionToken()
    await db.query("INSERT INTO admin_accounts(id,email_normalized,display_name,password_hash) VALUES($1,$2,'Synthetic admin','Synthetic')",[adminId,adminId+'@example.test'])
    await db.query("INSERT INTO admin_sessions(id,admin_id,token_hash,expires_at) VALUES($1,$2,$3,now()+interval '1 hour')",[randomUUID(),adminId,hashSessionToken(adminToken)])
    for(const [id,token] of [[ownerId,ownerToken],[otherId,otherToken]]){
      await db.query("INSERT INTO users(id,email_normalized,display_name,password_hash) VALUES($1,$2,'Synthetic owner','Synthetic')",[id,id+'@example.test'])
      await db.query("INSERT INTO auth_sessions(id,user_id,token_hash,expires_at) VALUES($1,$2,$3,now()+interval '1 hour')",[randomUUID(),id,hashSessionToken(token)])
    }
    const {protocolRepository}=await import('../src/modules/protocols/protocol.repository.js'),{clientCardRepository}=await import('../src/modules/client-cards/client-card.repository.js'),{clientIdentityRepository}=await import('../src/modules/client-identity/client-identity.repository.js')
    const setup=await pool.connect();let cardId:string,membershipId:string,clientId:string,clientToken:string
    try{await setup.query('BEGIN');const p=await protocolRepository(setup).createPublishedProtocol({role:'PSYCHOLOGIST',id:ownerId},{title:'Synthetic protocol',stageTitles:['One','Two']})
      const card=await clientCardRepository(setup).create(ownerId,{protocolVersionId:p.versionId,stageId:p.stages[0]!.id,clientRequestId:randomUUID()})
      const invite=new URL(card.credentials.link).hash.slice(1),identity=clientIdentityRepository(setup),prepared=await identity.prepare(invite,card.credentials.code);assert.ok(!('failure' in prepared))
      const accepted=await identity.acceptNew(invite,{code:card.credentials.code,setupToken:prepared.setupToken,pseudonym:'Synthetic client',password:'Synthetic safe passphrase'});assert.ok(!('failure' in accepted))
      cardId=card.card.id;membershipId=accepted.data.memberships[0]!.id;clientId=accepted.data.client.id;clientToken=accepted.token;await setup.query('COMMIT')
    }finally{setup.release()}
    server=createServer(createApp());await new Promise<void>((resolve,reject)=>{server!.once('error',reject);server!.listen(0,'127.0.0.1',resolve)})
    const addr=server.address();assert.ok(addr&&typeof addr!=='string');const base='http://127.0.0.1:'+addr.port+'/api/v1'
    const admin={Cookie:'pf_admin_session='+adminToken,'X-Expected-Admin-Id':adminId},psych={Cookie:'pf_session='+ownerToken,'X-Expected-Psychologist-Id':ownerId},other={Cookie:'pf_session='+otherToken,'X-Expected-Psychologist-Id':otherId},client={Cookie:'pf_client_session='+clientToken,'X-Expected-Client-Id':clientId}
    async function req(path:string,headers:Record<string,string>,method='GET',body?:unknown){return fetch(base+path,{method,headers:{...headers,Origin:origin,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)})}
    async function ok(path:string,h:Record<string,string>,method='GET',body?:unknown){const r=await req(path,h,method,body);assert.ok(r.ok,`${path} ${r.status} ${await r.clone().text()}`);return r.json()}
    async function deny(path:string,h:Record<string,string>,status:number,method='GET',body?:unknown,code?:string){const r=await req(path,h,method,body);assert.equal(r.status,status,await r.clone().text());if(code)assert.equal((await r.json()).error.code,code)}
    const path='/psychologist/client-cards/'+cardId+'/assignments/bundle',list='/psychologist/client-cards/'+cardId+'/assignments'
    const today=(await db.query("SELECT to_char((clock_timestamp() AT TIME ZONE 'UTC')::date,'YYYY-MM-DD') date")).rows[0].date
    const schedule={mode:'single' as const,total:1 as const,firstDate:today,timeZone:'UTC',earlyOpeningDays:0}
    async function version(scope:'GLOBAL'|'PERSONAL',owner=ownerId){
      const templateId=randomUUID(),versionId=randomUUID()
      if(scope==='GLOBAL')await db.query("INSERT INTO test_templates(id,scope,created_by_admin_id) VALUES($1,'GLOBAL',$2)",[templateId,adminId])
      else await db.query("INSERT INTO test_templates(id,scope,owner_psychologist_id) VALUES($1,'PERSONAL',$2)",[templateId,owner])
      await db.query("INSERT INTO test_template_versions(id,template_id,version_number,title,questions) VALUES($1,$2,1,'Synthetic test',$3::jsonb)",[versionId,templateId,JSON.stringify([{id:randomUUID(),type:'TEXT',prompt:'Neutral',required:true}])])
      return {templateId,versionId}
    }
    const v1=await version('GLOBAL'),v2=await version('PERSONAL'),foreign=await version('PERSONAL',otherId),v3=await version('GLOBAL')
    const item=(versionId:string)=>({clientRequestId:randomUUID(),schedule,source:{kind:'BUILT_IN',versionId,resultVisibility:'FULL'}})
    const input={clientRequestId:randomUUID(),expectedStageRevision:1,items:[item(v1.versionId),item(v2.versionId)]}
    const count=async()=> (await db.query('SELECT (SELECT count(*)::int FROM client_test_assignments) assignments,(SELECT count(*)::int FROM client_test_bundle_receipts) receipts')).rows[0]
    assert.deepEqual(await count(),{assignments:0,receipts:0})
    await deny(path,other,404,'POST',input);await deny(path,admin,401,'POST',input)
    await deny(path,{...psych,'X-Expected-Psychologist-Id':otherId},409,'POST',input,'SESSION_CHANGED')
    await deny(path,psych,422,'POST',{...input,items:[]});await deny(path,psych,422,'POST',{...input,items:Array.from({length:21},()=>item(v1.versionId))})
    await deny(path,psych,409,'POST',{...input,expectedStageRevision:2},'ASSIGNMENT_CONFLICT')
    await deny(path,psych,422,'POST',{...input,items:[item(v1.versionId),item(v1.versionId)]})
    await deny(path,psych,404,'POST',{...input,items:[item(v1.versionId),item(foreign.versionId)]})
    const invalid={...input,items:[item(v1.versionId),{...item(v2.versionId),source:{kind:'BUILT_IN',versionId:v2.versionId,resultVisibility:'SCORES_ONLY'}}]}
    await deny(path,psych,422,'POST',invalid)
    assert.deepEqual(await count(),{assignments:0,receipts:0})
    const responses=await Promise.all([req(path,psych,'POST',input),req(path,psych,'POST',input)])
    assert.deepEqual(responses.map(r=>r.status).sort(),[200,201])
    const receipt=await responses[0]!.json();assert.deepEqual(await responses[1]!.json(),receipt)
    assert.equal(receipt.assignmentIds.length,2);assert.equal(new Set(receipt.assignmentIds).size,2)
    assert.deepEqual(await count(),{assignments:2,receipts:1})
    const rows=(await ok(list,psych)).items
    assert.deepEqual(receipt.assignmentIds.map((id:string)=>rows.find((r:{id:string})=>r.id===id).source.versionId),[v1.versionId,v2.versionId])
    const clientRows=(await ok('/client/memberships/'+membershipId+'/assignments',client)).items
    assert.equal(clientRows.length,2);assert.ok(clientRows.every((r:{schedule:{availability:string}})=>r.schedule.availability==='AVAILABLE'))
    await deny(path,psych,409,'POST',{...input,items:[...input.items].reverse()},'ASSIGNMENT_CONFLICT')
    await deny(path,psych,409,'POST',{...input,clientRequestId:randomUUID()},'ASSIGNMENT_CONFLICT')
    await deny(path,psych,409,'POST',{...input,clientRequestId:randomUUID(),items:[item(v1.versionId)]},'ASSIGNMENT_CONFLICT')
    const transition='/psychologist/client-cards/'+cardId+'/stage-transition',stage=await ok(transition,psych)
    await ok(transition,psych,'POST',{clientRequestId:randomUUID(),expectedStageRevision:1,targetStageId:stage.stages.find((s:{id:string})=>s.id!==stage.currentStageId).id})
    assert.deepEqual(await ok(path,psych,'POST',input),receipt)
    await deny(path,psych,409,'POST',{clientRequestId:randomUUID(),expectedStageRevision:1,items:[item(v3.versionId)]},'ASSIGNMENT_CONFLICT')
    await db.query("CREATE FUNCTION reject_bundle_receipt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Synthetic failure'; END $$; CREATE TRIGGER reject_bundle_receipt BEFORE INSERT ON client_test_bundle_receipts FOR EACH ROW EXECUTE FUNCTION reject_bundle_receipt()")
    await deny(path,psych,500,'POST',{clientRequestId:randomUUID(),expectedStageRevision:2,items:[item(v3.versionId)]})
    assert.deepEqual(await count(),{assignments:2,receipts:1})
    await db.query('DROP TRIGGER reject_bundle_receipt ON client_test_bundle_receipts; DROP FUNCTION reject_bundle_receipt()')
    const catalog='/admin/external-test-catalog',url='https://example.org/'+schema+'/external'
    const draft=(await ok(catalog+'/drafts',admin,'POST',{clientRequestId:randomUUID(),title:'Synthetic external',url,sourceNote:''})).draft
    const published=(await ok(catalog+'/'+draft.id+'/publish',admin,'POST',{clientRequestId:randomUUID(),expectedRevision:draft.revision,expectedBaseVersionId:null})).card
    const external={clientRequestId:randomUUID(),schedule,source:{kind:'EXTERNAL',catalogVersionId:published.currentVersionId}}
    const externalBundle={clientRequestId:randomUUID(),expectedStageRevision:2,items:[item(v3.versionId),external]}
    const blockUrl='https://example.org/'+schema+'/blocked'
    await ok(catalog+'/blocks',admin,'POST',{clientRequestId:randomUUID(),url:blockUrl,reason:'Synthetic test'})
    await deny(path,psych,409,'POST',{...externalBundle,items:[item(v3.versionId),{clientRequestId:randomUUID(),schedule,source:{kind:'EXTERNAL',title:'Blocked',url:blockUrl,sourceNote:''}}]},'EXTERNAL_URL_BLOCKED')
    assert.deepEqual(await count(),{assignments:2,receipts:1})
    const externalReceipt=await ok(path,psych,'POST',externalBundle)
    assert.deepEqual(await count(),{assignments:4,receipts:2})
    await ok(catalog+'/'+draft.id+'/archive',admin,'POST',{clientRequestId:randomUUID(),expectedRevision:published.revision})
    assert.deepEqual(await ok(path,psych,'POST',externalBundle),externalReceipt)
    await deny(path,psych,409,'POST',{...externalBundle,clientRequestId:randomUUID(),items:[{...external,clientRequestId:randomUUID()}]},'CATALOG_CONFLICT')
    await assert.rejects(db.query('UPDATE client_test_bundle_receipts SET request_digest=request_digest WHERE id=$1',[receipt.batchId]),{code:'23514'})
    assert.deepEqual(await count(),{assignments:4,receipts:2})
  }finally{
    if(server)await new Promise<void>((resolve,reject)=>server!.close(e=>e?reject(e):resolve()))
    if(closePools)await closePools()
    if(previousOptions===undefined)delete process.env.PGOPTIONS;else process.env.PGOPTIONS=previousOptions
    await db.query('RESET search_path')
    if(created){assert.match(schema,/^bundle_race_[a-f0-9]{32}$/);const rows=(await db.query('SELECT tablename FROM pg_tables WHERE schemaname=$1',[schema])).rows
      assert.ok(rows.every(r=>expectedTables.has(r.tablename))||expectedTables.size===0);await db.query('DROP SCHEMA "'+schema+'" CASCADE');assert.equal((await db.query('SELECT to_regnamespace($1) schema',[schema])).rows[0].schema,null)}
    await db.end()
  }
})
