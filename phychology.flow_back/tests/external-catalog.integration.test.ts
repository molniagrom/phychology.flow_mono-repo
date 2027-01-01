import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {readdirSync} from 'node:fs'
import {createServer,type Server} from 'node:http'
import {test} from 'node:test'
import {Client} from 'pg'
import {hashSessionToken,newSessionToken} from '../src/modules/auth/session.js'
const origin=process.env.APP_ORIGIN??''
test('actual HTTP external catalog admin receipts, immutable versions, private favorites, scoped assignment and exact URL block',async()=>{
  assert.equal(process.env.NODE_ENV,'test')
  const u=new URL(process.env.DATABASE_URL??'');assert.equal(u.pathname,'/phychology_flow_test');assert.equal(u.username,'flow_test_app');assert.equal(u.port,'5432');assert.ok(['localhost','127.0.0.1','[::1]'].includes(u.hostname));assert.equal(u.search,'');assert.equal(u.hash,'')
  const db=new Client({connectionString:process.env.DATABASE_URL});await db.connect()
  const schema='external_catalog_race_'+randomUUID().replaceAll('-',''),previousOptions=process.env.PGOPTIONS
  let created=false,server:Server|undefined,closePools:(()=>Promise<unknown>)|undefined
  const expectedTables=new Set<string>()
  try{
    const target=(await db.query('SELECT current_database() db,current_user role,host(inet_server_addr()) ip,inet_server_port() port')).rows[0]
    assert.equal(target.db,'phychology_flow_test');assert.equal(target.role,'flow_test_app');assert.ok(['127.0.0.1','::1'].includes(target.ip));assert.equal(target.port,5432)
    assert.match(schema,/^external_catalog_race_[a-f0-9]{32}$/);await db.query('CREATE SCHEMA "'+schema+'"');created=true
    await db.query('SET search_path TO "'+schema+'"')
    const files=readdirSync('migrations').filter(f=>f.endsWith('.mjs')).sort().slice(0,27);assert.equal(files.length,27);assert.match(files[26]!,/create-external-test-catalog/)
    for(const file of files){const m=await import('../migrations/'+file) as {up(pgm:{sql(s:string):void}):void};const sql:string[]=[];m.up({sql(value){sql.push(value)}});for(const statement of sql)await db.query(statement)}
    for(const row of (await db.query('SELECT tablename FROM pg_tables WHERE schemaname=$1',[schema])).rows)expectedTables.add(row.tablename)
    assert.ok(expectedTables.has('external_catalog_tests')&&expectedTables.has('client_intakes'))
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
    const a='/admin/external-test-catalog',p='/psychologist/external-test-catalog',saved='/psychologist/saved-tests',assign='/psychologist/client-cards/'+cardId+'/assignments',personal='/psychologist/external-test-links',clientAssign='/client/memberships/'+membershipId+'/assignments'
    const url='https://example.org/synthetic#unique',body={clientRequestId:randomUUID(),title:'Synthetic external',url,sourceNote:'Synthetic note'}
    await deny(a,psych,401);await deny(p,admin,401);await deny(a,{...admin,'X-Expected-Admin-Id':randomUUID()},409)
    const createdDraft=await ok(a+'/drafts',admin,'POST',body),id=createdDraft.draft.id
    assert.deepEqual(await ok(a+'/drafts',admin,'POST',body),createdDraft)
    await deny(a+'/drafts',admin,409,'POST',{...body,title:'Different'},'CATALOG_CONFLICT')
    assert.equal((await ok(p,psych)).items.length,0);assert.equal((await ok(a,admin)).items[0].draftTitle,body.title)
    const changed=await ok(a+'/'+id+'/draft',admin,'PATCH',{...body,clientRequestId:randomUUID(),expectedRevision:1,expectedBaseVersionId:null,title:'Published v1'})
    const pubInput={clientRequestId:randomUUID(),expectedRevision:changed.draft.revision,expectedBaseVersionId:null}
    const published=await ok(a+'/'+id+'/publish',admin,'POST',pubInput),v1=published.card.currentVersionId
    assert.equal((await ok(p,psych)).items[0].versionId,v1);assert.equal((await ok(p,other)).items[0].versionId,v1)
    assert.equal((await ok(saved+'/EXTERNAL/'+id,psych,'PUT',{})).saved,true);assert.equal((await ok(saved+'/EXTERNAL/'+id,psych,'PUT',{})).saved,true)
    assert.equal((await ok(saved,psych)).items.length,1);assert.equal((await ok(saved,other)).items.length,0)
    const templateId=randomUUID(),testVersion=randomUUID()
    await db.query("INSERT INTO test_templates(id,scope,created_by_admin_id) VALUES($1,'GLOBAL',$2)",[templateId,adminId])
    await db.query("INSERT INTO test_template_versions(id,template_id,version_number,title,questions) VALUES($1,$2,1,'Synthetic built in',$3::jsonb)",[testVersion,templateId,JSON.stringify([{id:randomUUID(),type:'TEXT',prompt:'Neutral',required:false}])])
    assert.equal((await ok(saved+'/BUILT_IN/'+templateId,psych,'PUT',{})).saved,true)
    const f=(await ok(saved,psych)).items.find((i:{kind:string})=>i.kind==='BUILT_IN');assert.equal(f.item.versionId,testVersion);assert.ok(!('questions' in f.item)&&!('scoringPlan' in f.item));assert.equal(f.item.publishedAt,new Date(f.item.publishedAt).toISOString())
    const today=(await db.query("SELECT to_char((clock_timestamp() AT TIME ZONE 'UTC')::date,'YYYY-MM-DD') date")).rows[0].date
    const schedule={mode:'single' as const,total:1 as const,firstDate:today,timeZone:'UTC',earlyOpeningDays:0}
    const assignmentInput={clientRequestId:randomUUID(),schedule,source:{kind:'EXTERNAL',catalogVersionId:v1}}
    const assignment=(await ok(assign,psych,'POST',assignmentInput)).assignment
    assert.equal(assignment.source.url,url);assert.equal(assignment.source.catalogVersionId,v1)
    await deny(assign,other,404,'POST',assignmentInput)
    assert.equal((await ok(clientAssign+'/'+assignment.id,client)).assignment.content.url,url)
    await ok(personal,psych,'POST',{title:'Private link',url,sourceNote:''})
    const next=await ok(a+'/'+id+'/draft',admin,'POST',{clientRequestId:randomUUID(),expectedVersionId:v1})
    await deny(a+'/'+id+'/draft',admin,409,'PATCH',{...body,clientRequestId:randomUUID(),expectedRevision:next.draft.revision,expectedBaseVersionId:null},'CATALOG_CONFLICT')
    const v2draft=await ok(a+'/'+id+'/draft',admin,'PATCH',{clientRequestId:randomUUID(),expectedRevision:next.draft.revision,expectedBaseVersionId:v1,title:'Published v2',url:'https://example.org/synthetic#new',sourceNote:''})
    const v2=(await ok(a+'/'+id+'/publish',admin,'POST',{clientRequestId:randomUUID(),expectedRevision:v2draft.draft.revision,expectedBaseVersionId:v1})).card
    await deny(assign,psych,409,'POST',{...assignmentInput,clientRequestId:randomUUID()},'CATALOG_CONFLICT')
    const archived=await ok(a+'/'+id+'/archive',admin,'POST',{clientRequestId:randomUUID(),expectedRevision:v2.revision});assert.equal(archived.card.status,'ARCHIVED')
    const mixed=(await ok(saved,psych)).items;const archivedFavorite=mixed.find((i:{kind:string})=>i.kind==='EXTERNAL');assert.equal(archivedFavorite.availability,'UNAVAILABLE');assert.equal(archivedFavorite.item,null);const builtInFavorite=mixed.find((i:{kind:string})=>i.kind==='BUILT_IN');assert.equal(builtInFavorite.item.publishedAt,new Date(builtInFavorite.item.publishedAt).toISOString());assert.equal(builtInFavorite.item.versionId,testVersion)
    const replay=(await ok(assign,psych,'POST',assignmentInput)).assignment;assert.equal(replay.id,assignment.id);assert.equal(replay.source.url,url)
    const activeDraft=await ok(a+'/drafts',admin,'POST',{...body,clientRequestId:randomUUID(),title:'Other catalog item'})
    const active=(await ok(a+'/'+activeDraft.draft.id+'/publish',admin,'POST',{clientRequestId:randomUUID(),expectedRevision:1,expectedBaseVersionId:null})).card
    assert.equal((await ok(saved+'/EXTERNAL/'+active.id,psych,'PUT',{})).saved,true)
    const {externalService}=await import('../src/modules/external-results/external.service.js'),{stageTransitionService}=await import('../src/modules/client-cards/stage-transition.service.js'),{runAssignmentTransaction}=await import('../src/modules/test-assignments/assignment.repository.js')
    const method=await runAssignmentTransaction(pool,conn=>externalService(conn).createMethod(ownerToken,ownerId,{clientRequestId:randomUUID(),title:'Synthetic method',fields:[{label:'Value',min:'0.00',max:'10.00'}]}))
    const cardStage=await runAssignmentTransaction(pool,conn=>stageTransitionService(conn).preview(ownerToken,ownerId,cardId))
    const targetStage=cardStage.stages.find(stage=>stage.id!==cardStage.currentStageId)!.id
    const recSource={kind:'EXTERNAL' as const,methodVersionId:method.method.versionId,title:'Synthetic recommended link',url,sourceNote:''}
    const cfg=await runAssignmentTransaction(pool,conn=>stageTransitionService(conn).recommendations.put(ownerToken,ownerId,cardStage.protocolVersionId,targetStage,{expectedRevision:0,items:[recSource]}))
    assert.equal(cfg.revision,1)
    const blockInput={clientRequestId:randomUUID(),url,reason:'Synthetic moderation'}
    const blocked=(await ok(a+'/blocks',admin,'POST',blockInput)).block
    assert.deepEqual((await ok(a+'/blocks',admin,'POST',blockInput)).block,blocked)
    const blockedVersion=(await ok(p+'/versions/'+active.currentVersionId,psych)).item;assert.equal(blockedVersion.availability,'BLOCKED');assert.ok(!('url' in blockedVersion))
    assert.equal((await ok(p+'?search=example.org',psych)).total,0)
    const blockedFavorite=(await ok(saved,psych)).items.find((i:{id:string})=>i.id===active.id);assert.equal(blockedFavorite.availability,'BLOCKED');assert.ok(!('url' in blockedFavorite.item))
    const originalPublishReplay=(await ok(a+'/'+id+'/publish',admin,'POST',pubInput)).card;assert.equal(originalPublishReplay.currentVersionId,v1);assert.equal(originalPublishReplay.version.availability,'BLOCKED')
    const hidden=(await ok(assign,psych,'POST',assignmentInput)).assignment;assert.equal(hidden.id,assignment.id);assert.equal(hidden.source.linkStatus,'BLOCKED');assert.ok(!('url' in hidden.source))
    const list=(await ok(assign,psych)).items.find((i:{id:string})=>i.id===assignment.id);assert.ok(!('url' in list.source));assert.equal(list.source.linkStatus,'BLOCKED')
    const content=(await ok(clientAssign+'/'+assignment.id,client)).assignment.content;assert.equal(content.linkStatus,'BLOCKED');assert.ok(!('url' in content))
    const privateList=(await ok(personal,psych)).items[0];assert.equal(privateList.linkStatus,'BLOCKED');assert.ok(!('url' in privateList))
    const staged=await runAssignmentTransaction(pool,conn=>stageTransitionService(conn).recommendations.get(ownerToken,ownerId,cardStage.protocolVersionId,targetStage))
    assert.equal(staged.items[0]?.kind,'EXTERNAL');assert.ok(!('url' in staged.items[0]!));assert.equal((staged.items[0] as {linkStatus?:string}).linkStatus,'BLOCKED')
    await assert.rejects(runAssignmentTransaction(pool,conn=>stageTransitionService(conn).recommendations.previewPlan(ownerToken,ownerId,cardId,{expectedStageRevision:cardStage.stageRevision,targetStageId:targetStage,expectedRecommendationsRevision:cfg.revision,items:[{clientRequestId:randomUUID(),schedule,source:recSource}]})),{code:'EXTERNAL_URL_BLOCKED'})
    await deny(personal,psych,409,'POST',{title:'Blocked',url,sourceNote:''},'EXTERNAL_URL_BLOCKED')
    await deny(assign,psych,409,'POST',{clientRequestId:randomUUID(),schedule,source:{kind:'EXTERNAL',title:'Blocked',url,sourceNote:''}},'EXTERNAL_URL_BLOCKED')
    assert.equal((await db.query('SELECT count(*)::int n FROM client_test_assignments WHERE card_id=$1',[cardId])).rows[0].n,1)
    await assert.rejects(db.query('UPDATE external_catalog_test_versions SET title=$2 WHERE id=$1',[v1,'Mutation']),{code:'23514'})
    await ok(a+'/blocks/'+blocked.id+'/release',admin,'POST',{clientRequestId:randomUUID(),expectedRevision:blocked.revision})
    assert.equal((await ok(clientAssign+'/'+assignment.id,client)).assignment.content.url,url)
    assert.equal((await ok(saved+'/EXTERNAL/'+id,psych,'DELETE')).saved,false)
    await deny(saved+'/EXTERNAL/'+active.id,other,422,'PUT',{unexpected:true})
    await deny(saved+'/EXTERNAL/'+active.id,other,422,'DELETE',{})
    const archiver=await pool.connect(),favoriter=await pool.connect();let saving:Promise<unknown>|undefined
    try{
      const {externalCatalogService}=await import('../src/modules/external-test-catalog/catalog.service.js')
      await archiver.query('BEGIN');await favoriter.query('BEGIN')
      await externalCatalogService(archiver).archive(adminToken,adminId,active.id,{clientRequestId:randomUUID(),expectedRevision:active.revision})
      const save=externalCatalogService(favoriter).saveFavorite(otherToken,otherId,'EXTERNAL',active.id);saving=save;void save.catch(()=>undefined)
      const pid=(favoriter as unknown as {processID:number}).processID
      let waiting=false
      for(let i=0;i<80;i++){await archiver.query('SELECT pg_stat_clear_snapshot()');const row=(await archiver.query('SELECT wait_event_type FROM pg_stat_activity WHERE pid=$1',[pid])).rows[0];if(row?.wait_event_type==='Lock'){waiting=true;break};await new Promise(resolve=>setTimeout(resolve,25))}
      assert.ok(waiting);await archiver.query('COMMIT');await assert.rejects(save,{code:'NOT_FOUND'});saving=undefined;await favoriter.query('ROLLBACK')
      assert.equal((await ok(saved,other)).total,0)
    }finally{await archiver.query('ROLLBACK');if(saving)await saving.catch(()=>undefined);await favoriter.query('ROLLBACK');archiver.release();favoriter.release()}
    // Opposite ordered URL plans on two distinct cards must use a common
    // sorted lock order; second preview waits then completes without deadlock.
    const method2=await runAssignmentTransaction(pool,conn=>externalService(conn).createMethod(ownerToken,ownerId,{clientRequestId:randomUUID(),title:'Synthetic method 2',fields:[{label:'Value',min:'0.00',max:'10.00'}]}))
    const card2=await runAssignmentTransaction(pool,async conn=>{
      const c=await clientCardRepository(conn).create(ownerId,{protocolVersionId:cardStage.protocolVersionId,stageId:targetStage,clientRequestId:randomUUID()})
      const invite2=new URL(c.credentials.link).hash.slice(1),accepted=await clientIdentityRepository(conn).acceptExisting(invite2,c.credentials.code,'Synthetic second client',clientToken,clientId)
      assert.ok(!('failure' in accepted));return c.card.id
    })
    const rec2={kind:'EXTERNAL' as const,methodVersionId:method2.method.versionId,title:'Synthetic second recommendation',url:'https://example.org/synthetic#ordered',sourceNote:''}
    const items=[{clientRequestId:randomUUID(),schedule,source:recSource},{clientRequestId:randomUUID(),schedule,source:rec2}]
    const left=await pool.connect(),right=await pool.connect();let pending:Promise<unknown>|undefined
    try{
      await left.query('BEGIN');await right.query('BEGIN')
      const first=await stageTransitionService(left).recommendations.previewPlan(ownerToken,ownerId,cardId,{expectedStageRevision:cardStage.stageRevision,targetStageId:targetStage,expectedRecommendationsRevision:1,items})
      assert.equal(first.items.length,2)
      const second=stageTransitionService(right).recommendations.previewPlan(ownerToken,ownerId,card2,{expectedStageRevision:1,targetStageId:cardStage.currentStageId,expectedRecommendationsRevision:0,items:[...items].reverse()});pending=second;void second.catch(()=>undefined)
      const pid=(right as unknown as {processID:number}).processID
      let waiting=false
      for(let i=0;i<80;i++){await left.query('SELECT pg_stat_clear_snapshot()');const row=(await left.query('SELECT wait_event_type FROM pg_stat_activity WHERE pid=$1',[pid])).rows[0];if(row?.wait_event_type==='Lock'){waiting=true;break};await new Promise(resolve=>setTimeout(resolve,25))}
      assert.ok(waiting);await left.query('COMMIT');assert.equal((await second).items.length,2);pending=undefined;await right.query('COMMIT')
    }finally{await left.query('ROLLBACK');if(pending)await pending.catch(()=>undefined);await right.query('ROLLBACK');left.release();right.release()}
    // Real competing write: block holds the absent URL advisory lock;
    // direct assignment's real transaction must wait, then reject after commit.
    const raceUrl='https://example.org/synthetic#race'
    const aConn=await pool.connect(),bConn=await pool.connect()
    let competing:Promise<unknown>|undefined
    try{
      const {externalCatalogService}=await import('../src/modules/external-test-catalog/catalog.service.js'),{assignmentService}=await import('../src/modules/test-assignments/assignment.service.js')
      await aConn.query('BEGIN');await bConn.query('BEGIN')
      await externalCatalogService(aConn).block(adminToken,adminId,{clientRequestId:randomUUID(),url:raceUrl,reason:'Synthetic race'})
      const second=(async()=>{await assignmentService(bConn).authorizePsych(ownerToken,ownerId);return assignmentService(bConn).create(ownerId,cardId,{clientRequestId:randomUUID(),schedule,source:{kind:'EXTERNAL',title:'Race',url:raceUrl,sourceNote:''}})})()
      competing=second;void second.catch(()=>undefined)
      const pid=(await aConn.query('SELECT pg_backend_pid() pid')).rows[0].pid
      const waitingPid=(bConn as unknown as {processID:number}).processID
      assert.notEqual(pid,waitingPid)
      let waiting=false
      for(let i=0;i<80;i++){
        await aConn.query('SELECT pg_stat_clear_snapshot()')
        const row=(await aConn.query('SELECT wait_event_type FROM pg_stat_activity WHERE pid=$1',[waitingPid])).rows[0]
        if(row?.wait_event_type==='Lock'){waiting=true;break}
        await new Promise(resolve=>setTimeout(resolve,25))
      }
      assert.ok(waiting,'assignment must wait on URL lock');await aConn.query('COMMIT')
      await assert.rejects(second,{code:'EXTERNAL_URL_BLOCKED'});competing=undefined;await bConn.query('ROLLBACK')
    }finally{await aConn.query('ROLLBACK');if(competing)await competing.catch(()=>undefined);await bConn.query('ROLLBACK');aConn.release();bConn.release()}
  }finally{
    if(server)await new Promise<void>((resolve,reject)=>server!.close(e=>e?reject(e):resolve()))
    if(closePools)await closePools()
    if(previousOptions===undefined)delete process.env.PGOPTIONS;else process.env.PGOPTIONS=previousOptions
    await db.query('RESET search_path')
    if(created){assert.match(schema,/^external_catalog_race_[a-f0-9]{32}$/);const rows=(await db.query('SELECT tablename FROM pg_tables WHERE schemaname=$1',[schema])).rows
      assert.ok(rows.every(r=>expectedTables.has(r.tablename))||expectedTables.size===0);await db.query('DROP SCHEMA "'+schema+'" CASCADE');assert.equal((await db.query('SELECT to_regnamespace($1) schema',[schema])).rows[0].schema,null)}
    await db.end()
  }
})
