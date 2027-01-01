import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {readdirSync} from 'node:fs'
import {createServer,type Server} from 'node:http'
import {test} from 'node:test'
import {Client} from 'pg'
import {hashSessionToken,newSessionToken} from '../src/modules/auth/session.js'
const origin=process.env.APP_ORIGIN??''
test('actual reviewed import: two roles, atomic receipt and draft, strict reviewed content, race and replay after deletion/publication',async()=>{
  assert.equal(process.env.NODE_ENV,'test');const u=new URL(process.env.DATABASE_URL??'')
  assert.equal(u.pathname,'/phychology_flow_test');assert.equal(u.username,'flow_test_app');assert.equal(u.port,'5432');assert.ok(['localhost','127.0.0.1','[::1]'].includes(u.hostname));assert.equal(u.search,'');assert.equal(u.hash,'')
  const db=new Client({connectionString:process.env.DATABASE_URL});await db.connect()
  const schema='reviewed_import_race_'+randomUUID().replaceAll('-',''),previousOptions=process.env.PGOPTIONS
  let created=false,server:Server|undefined,closePools:(()=>Promise<unknown>)|undefined
  const expectedTables=new Set<string>()
  try{
    const target=(await db.query('SELECT current_database() db,current_user role,host(inet_server_addr()) ip,inet_server_port() port')).rows[0]
    assert.equal(target.db,'phychology_flow_test');assert.equal(target.role,'flow_test_app');assert.ok(['127.0.0.1','::1'].includes(target.ip));assert.equal(target.port,5432)
    assert.match(schema,/^reviewed_import_race_[a-f0-9]{32}$/);await db.query('CREATE SCHEMA "'+schema+'"');created=true
    await db.query('SET search_path TO "'+schema+'"')
    const files=readdirSync('migrations').filter(f=>f.endsWith('.mjs')).sort().slice(0,29);assert.equal(files.length,29);assert.match(files[28]!,/create-reviewed-test-import-receipts/)
    for(const file of files){const migration=await import('../migrations/'+file) as {up(pgm:{sql(s:string):void}):void};const sql:string[]=[];migration.up({sql(value){sql.push(value)}});for(const statement of sql)await db.query(statement)}
    for(const row of (await db.query('SELECT tablename FROM pg_tables WHERE schemaname=$1',[schema])).rows)expectedTables.add(row.tablename)
    assert.ok(expectedTables.has('test_template_import_receipts'))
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
    server=createServer(createApp());await new Promise<void>((resolve,reject)=>{server!.once('error',reject);server!.listen(0,'127.0.0.1',resolve)})
    const addr=server.address();assert.ok(addr&&typeof addr!=='string');const base='http://127.0.0.1:'+addr.port+'/api/v1'
    const admin={Cookie:'pf_admin_session='+adminToken,'X-Expected-Admin-Id':adminId},psych={Cookie:'pf_session='+ownerToken,'X-Expected-Psychologist-Id':ownerId},other={Cookie:'pf_session='+otherToken,'X-Expected-Psychologist-Id':otherId}
    const a='/admin/test-templates',p='/psychologist/test-templates'
    async function req(path:string,headers:Record<string,string>,method='GET',body?:unknown){return fetch(base+path,{method,headers:{...headers,Origin:origin,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)})}
    async function expect(path:string,h:Record<string,string>,status:number,method='GET',body?:unknown,code?:string){const r=await req(path,h,method,body);assert.equal(r.status,status,await r.clone().text());const data=await r.json();if(code)assert.equal(data.error.code,code);return data}
    const input={clientRequestId:randomUUID(),confirmed:true,title:'  Reviewed synthetic  ',author:'Synthetic',instructions:'Generic instructions',questions:[{id:randomUUID(),type:'SINGLE_CHOICE',prompt:'  Neutral question  ',required:false,options:[' Alpha ','Beta']}]}
    const count=async()=> (await db.query(`SELECT (SELECT count(*)::int FROM test_templates) templates,(SELECT count(*)::int FROM test_template_drafts) drafts,(SELECT count(*)::int FROM test_template_import_receipts) receipts,(SELECT count(*)::int FROM test_template_versions) versions`)).rows[0]
    const empty=await count()
    await expect(a+'/import-reviewed',psych,401,'POST',input);await expect(p+'/import-reviewed',admin,401,'POST',input)
    await expect(p+'/import-reviewed',{...psych,'X-Expected-Psychologist-Id':otherId},409,'POST',input,'SESSION_CHANGED')
    for(const bad of [{...input,confirmed:false},{...input,questions:[]},{...input,title:' '},{...input,scoringPlan:{}},{...input,pdf:'data:application/pdf,synthetic'},{...input,copyAllowed:true},{...input,questions:[{...input.questions[0],options:['same',' same ']}]}])await expect(a+'/import-reviewed',admin,422,'POST',bad,'VALIDATION_ERROR')
    assert.deepEqual(await count(),empty)
    const createdAdmin=await expect(a+'/import-reviewed',admin,201,'POST',input)
    assert.equal(createdAdmin.status,'CREATED');assert.equal(createdAdmin.draftRevision,createdAdmin.draft.revision);assert.equal(createdAdmin.templateId,createdAdmin.draft.templateId)
    assert.equal(createdAdmin.draft.scope,'GLOBAL');assert.equal(createdAdmin.draft.copyAllowed,false);assert.equal(createdAdmin.draft.kind,'UNSCORED');assert.equal(createdAdmin.draft.scoringPlan,null)
    assert.equal(createdAdmin.draft.title,'Reviewed synthetic');assert.deepEqual(createdAdmin.draft.questions[0].options,['Alpha','Beta'])
    const receipt={status:'REPLAY',templateId:createdAdmin.templateId,draftRevision:createdAdmin.draftRevision,draft:null}
    assert.deepEqual(await expect(a+'/import-reviewed',admin,200,'POST',input),receipt)
    await expect(a+'/import-reviewed',admin,409,'POST',{...input,title:'Different'},'IMPORT_CONFLICT')
    await expect(p+'/'+createdAdmin.templateId+'/draft',psych,404)
    const publish=await expect(a+'/'+createdAdmin.templateId+'/draft/publish',admin,201,'POST',{expectedRevision:createdAdmin.draftRevision,expectedBaseVersionId:null})
    assert.ok(publish.template.versionId)
    assert.deepEqual(await expect(a+'/import-reviewed',admin,200,'POST',input),receipt)
    const ps=await expect(p+'/import-reviewed',psych,201,'POST',input)
    assert.equal(ps.draft.scope,'PERSONAL');assert.notEqual(ps.templateId,createdAdmin.templateId)
    await expect(p+'/'+ps.templateId+'/draft',other,404)
    const another=await expect(p+'/import-reviewed',other,201,'POST',input);assert.notEqual(another.templateId,ps.templateId)
    await expect(p+'/'+ps.templateId+'/draft',psych,200,'DELETE',{expectedRevision:ps.draftRevision,expectedBaseVersionId:null})
    assert.deepEqual(await expect(p+'/import-reviewed',psych,200,'POST',input),{status:'REPLAY',templateId:ps.templateId,draftRevision:ps.draftRevision,draft:null})
    await expect(p+'/'+ps.templateId+'/draft',psych,404)
    const race={...input,clientRequestId:randomUUID()}
    const responses=await Promise.all([req(p+'/import-reviewed',psych,'POST',race),req(p+'/import-reviewed',psych,'POST',race)])
    assert.deepEqual(responses.map(r=>r.status).sort(),[200,201]);const result=await Promise.all(responses.map(r=>r.json()));assert.equal(result[0].templateId,result[1].templateId)
    const before=await count(),fail={...input,clientRequestId:randomUUID()}
    await db.query(`CREATE FUNCTION reject_synthetic_import_receipt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.client_request_id='${fail.clientRequestId}'::uuid THEN RAISE EXCEPTION 'Synthetic rollback' USING ERRCODE='23514'; END IF; RETURN NEW; END; $$;
      CREATE TRIGGER reject_synthetic_import_receipt BEFORE INSERT ON test_template_import_receipts FOR EACH ROW EXECUTE FUNCTION reject_synthetic_import_receipt()`)
    await expect(p+'/import-reviewed',psych,500,'POST',fail)
    assert.deepEqual(await count(),before)
    await db.query('DROP TRIGGER reject_synthetic_import_receipt ON test_template_import_receipts; DROP FUNCTION reject_synthetic_import_receipt()')
    await expect(p+'/import-reviewed',psych,201,'POST',fail)
    await assert.rejects(db.query('UPDATE test_template_import_receipts SET request_digest=request_digest WHERE template_id=$1',[ps.templateId]),{code:'23514'})
    assert.equal((await db.query('SELECT count(*)::int n FROM test_template_import_receipts WHERE client_request_id=$1',[input.clientRequestId])).rows[0].n,3)
  }finally{
    if(server)await new Promise<void>((resolve,reject)=>server!.close(e=>e?reject(e):resolve()))
    if(closePools)await closePools()
    if(previousOptions===undefined)delete process.env.PGOPTIONS;else process.env.PGOPTIONS=previousOptions
    await db.query('RESET search_path')
    if(created){assert.match(schema,/^reviewed_import_race_[a-f0-9]{32}$/);const rows=(await db.query('SELECT tablename FROM pg_tables WHERE schemaname=$1',[schema])).rows
      assert.ok(rows.every(r=>expectedTables.has(r.tablename))||expectedTables.size===0);await db.query('DROP SCHEMA "'+schema+'" CASCADE');assert.equal((await db.query('SELECT to_regnamespace($1) schema',[schema])).rows[0].schema,null)}
    await db.end()
  }
})
