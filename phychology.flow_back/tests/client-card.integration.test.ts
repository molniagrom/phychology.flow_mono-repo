import assert from 'node:assert/strict'
import {randomUUID,createHmac} from 'node:crypto'
import {createServer,type Server} from 'node:http'
import {before,after,test} from 'node:test'
import {z} from 'zod'
import type {PoolClient} from 'pg'
import {createApp} from '../src/app.js'
import {pool} from '../src/db/pool.js'
import {auditPool,auditService} from '../src/modules/audit/audit.service.js'
import {hashSessionToken,newSessionToken} from '../src/modules/auth/session.js'
import {protocolRepository,type PublishedProtocol} from '../src/modules/protocols/protocol.repository.js'
import {clientCardRepository,invitationTokenHash,type ClientCard} from '../src/modules/client-cards/client-card.repository.js'
import type {CardTransactionRunner} from '../src/modules/client-cards/client-card.routes.js'
import {clientIdentityRepository} from '../src/modules/client-identity/client-identity.repository.js'

const path='/api/v1/psychologist/client-cards'
const previewPath='/api/v1/client-invitations/preview'
const origin=process.env.APP_ORIGIN??''
let db:PoolClient, server:Server, base:string
const fixtures:Array<{id:string;token:string}>=[]
const requestIds=new Set<string>()
let owner:typeof fixtures[number],other:typeof fixtures[number],own:PublishedProtocol,foreign:PublishedProtocol
let card:ClientCard,link:string,code:string,createBody:{protocolVersionId:string;stageId:string;clientRequestId:string}

function guard(){
  assert.equal(process.env.NODE_ENV,'test')
  const u=new URL(process.env.DATABASE_URL??'')
  assert.ok(['postgres:','postgresql:'].includes(u.protocol))
  assert.ok(['localhost','127.0.0.1','[::1]'].includes(u.hostname))
  assert.equal(u.port,'5432');assert.equal(u.username,'flow_test_app');assert.equal(u.pathname,'/phychology_flow_test')
  assert.equal(u.search,'');assert.equal(u.hash,'')
}
async function verify(c:PoolClient){
  assert.deepEqual((await c.query('SELECT current_database() db,current_user role')).rows[0],{db:'phychology_flow_test',role:'flow_test_app'})
}
async function fixture(){
  const id=randomUUID(),token=newSessionToken()
  await db.query("INSERT INTO users(id,email_normalized,display_name,password_hash) VALUES($1,$2,'Synthetic card owner','not-a-login-hash')",[id,'client-card-'+id+'@example.test'])
  await db.query("INSERT INTO auth_sessions(id,user_id,token_hash,expires_at) VALUES($1,$2,$3,now()+interval '1 hour')",[randomUUID(),id,hashSessionToken(token)])
  const item={id,token};fixtures.push(item);return item
}
const rollbackRunner:CardTransactionRunner=async work=>{
  await db.query('SAVEPOINT card_http')
  try{
    const result=await work(clientCardRepository(db))
    await db.query('RELEASE SAVEPOINT card_http');return result
  }catch(e){
    await db.query('ROLLBACK TO SAVEPOINT card_http');await db.query('RELEASE SAVEPOINT card_http');throw e
  }
}
before(async()=>{
  guard();db=await pool.connect();await verify(db)
  assert.equal((await db.query('SELECT count(*)::int n FROM client_cards')).rows[0].n,0)
  await db.query('BEGIN');owner=await fixture();other=await fixture();await db.query('COMMIT')
  await db.query('BEGIN')
  const repo=protocolRepository(db)
  own=await repo.createPublishedProtocol({role:'PSYCHOLOGIST',id:owner.id},{title:'Synthetic sequence',stageTitles:['One','Two']})
  foreign=await repo.createPublishedProtocol({role:'PSYCHOLOGIST',id:other.id},{title:'Other sequence',stageTitles:['Other']})
  server=createServer(createApp(undefined,undefined,rollbackRunner))
  await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)})
  const addr=server.address();assert.ok(addr&&typeof addr!=='string');base='http://127.0.0.1:'+addr.port
  createBody={protocolVersionId:own.versionId,stageId:own.stages[0]!.id,clientRequestId:randomUUID()}
})
after(async()=>{
  try{
    if(server?.listening)await new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve()))
    if(db){
      await db.query('ROLLBACK');await auditService.flush();await verify(db);await db.query('BEGIN')
      const ids=fixtures.map(f=>f.id)
      try{
        await db.query('DELETE FROM audit_logs WHERE request_id=ANY($1::uuid[])',[[...requestIds]])
        await db.query('DELETE FROM auth_sessions WHERE user_id=ANY($1::uuid[])',[ids])
        await db.query('DELETE FROM users WHERE id=ANY($1::uuid[])',[ids])
        await db.query('COMMIT')
      }catch(error){await db.query('ROLLBACK');throw error}
      assert.equal((await db.query('SELECT count(*)::int n FROM client_cards')).rows[0].n,0)
      assert.equal((await db.query('SELECT count(*)::int n FROM client_invitations')).rows[0].n,0)
    }
  }finally{db?.release();await Promise.all([pool.end(),auditPool.end()])}
})
function headers(f:typeof fixtures[number],expected=f.id){
  return new Headers({Cookie:'pf_session='+f.token,'X-Expected-Psychologist-Id':expected,Origin:origin,'Content-Type':'application/json'})
}
function post(f:typeof fixtures[number],body:unknown,expected=f.id):RequestInit{
  return {method:'POST',headers:headers(f,expected),body:JSON.stringify(body)}
}
async function request(suffix='',init?:RequestInit,route=path){
  const r=await fetch(base+route+suffix,init)
  requestIds.add(z.uuid().parse(r.headers.get('X-Request-Id')))
  assert.equal(r.headers.get('Cache-Control'),'no-store')
  return r
}
async function denied(r:Response,status:number,errorCode:string){
  assert.equal(r.status,status);assert.equal((await r.json()).error.code,errorCode)
}
async function preview(token:string){
  const r=await request('',{headers:{'X-Invitation-Token':token}},previewPath)
  assert.equal(r.headers.get('Referrer-Policy'),'no-referrer');return r
}
const invitationDto=z.strictObject({id:z.uuid(),status:z.enum(['ACTIVE','REVOKED','EXPIRED','CONSUMED']),createdAt:z.iso.datetime(),expiresAt:z.iso.datetime(),revokedAt:z.iso.datetime().nullable(),consumedAt:z.iso.datetime().nullable()})
const cardDto=z.strictObject({id:z.uuid(),number:z.number().int().positive(),createdAt:z.iso.datetime(),protocolVersionId:z.uuid(),protocolVersionNumber:z.number().int().positive(),protocolTitle:z.string(),stageId:z.uuid(),stageTitle:z.string(),pseudonym:z.string().nullable(),invitation:invitationDto})
const issueDto=z.strictObject({card:cardDto,credentials:z.strictObject({link:z.string(),code:z.string().regex(/^[0-9A-HJKMNP-TV-Z]{12}$/)})})
test('real auth, expected identity, exact origin and strict stage selection',async()=>{
  await denied(await request(),401,'UNAUTHENTICATED')
  await denied(await request('',post(other,createBody,owner.id)),409,'SESSION_CHANGED')
  const bad=post(owner,createBody);(bad.headers as Headers).set('Origin','https://bad.example.test')
  await denied(await request('',bad),403,'ORIGIN_FORBIDDEN')
  await denied(await request('',post(owner,{...createBody,alias:'no'})),422,'VALIDATION_ERROR')
  await denied(await request('',post(owner,{...createBody,stageId:foreign.stages[0]!.id})),404,'NOT_FOUND')
  await denied(await request('',post(owner,{...createBody,protocolVersionId:foreign.versionId,stageId:foreign.stages[0]!.id})),404,'NOT_FOUND')
  await denied(await request('?limit=1&limit=2',{headers:headers(owner)}),422,'VALIDATION_ERROR')
  assert.equal((await db.query('SELECT count(*)::int n FROM client_cards')).rows[0].n,0)
})
test('atomic issue, exact protocol version, no secret persistence and replay blocked',async()=>{
  const r=await request('',post(owner,createBody));assert.equal(r.status,201)
  const issued=issueDto.parse(await r.json());card=issued.card;link=issued.credentials.link;code=issued.credentials.code
  const url=new URL(link);assert.equal(url.origin,origin);assert.equal(url.pathname,'/invite');assert.equal(url.search,'');assert.equal(card.number,1);assert.equal(card.protocolVersionId,own.versionId);assert.equal(card.stageId,own.stages[0]!.id)
  assert.equal(Date.parse(card.invitation.expiresAt)-Date.parse(card.invitation.createdAt),72*3600*1000)
  const token=url.hash.slice(1);assert.match(token,/^[A-Za-z0-9_-]{43}$/)
  const row=(await db.query('SELECT token_hash,code_hash FROM client_invitations WHERE id=$1',[card.invitation.id])).rows[0]
  assert.deepEqual(row.token_hash,invitationTokenHash(token))
  assert.deepEqual(row.code_hash,createHmac('sha256',Buffer.from(token,'base64url')).update('client-invitation-code-v1\0').update(code).digest())
  await denied(await request('',post(owner,createBody)),409,'CARD_ALREADY_CREATED')
  const page=await request('',{headers:headers(owner)});const result=await page.json();assert.equal(result.total,1);assert.deepEqual(cardDto.parse(result.items[0]),card)
  assert.ok(!JSON.stringify(result).includes(token));assert.ok(!JSON.stringify(result).includes(code))
  const empty=await request('',{headers:headers(other)});assert.deepEqual(await empty.json(),{items:[],page:1,limit:20,total:0})
  await denied(await request('/'+card.id,{headers:headers(other)}),404,'NOT_FOUND')
  await denied(await request('/'+card.id+'/invitations/reissue',post(other,{expectedInvitationId:card.invitation.id})),404,'NOT_FOUND')
  const r2=await request('',post(owner,{...createBody,clientRequestId:randomUUID()}));assert.equal(r2.status,201);assert.equal(issueDto.parse(await r2.json()).card.number,2)
})
test('preview is neutral and repeatable; reissue, stale CAS and revoke are exact',async()=>{
  const token=new URL(link).hash.slice(1)
  for(let i=0;i<2;i++){const r=await preview(token);assert.equal(r.status,200);assert.deepEqual(await r.json(),{status:'AVAILABLE'})}
  await denied(await preview('not-a-token'),404,'NOT_FOUND')
  const oldId=card.invitation.id
  const rotate=await request('/'+card.id+'/invitations/reissue',post(owner,{expectedInvitationId:oldId}));assert.equal(rotate.status,201)
  const issued=issueDto.parse(await rotate.json());assert.notEqual(issued.credentials.link,link);assert.notEqual(issued.card.invitation.id,oldId);assert.equal(issued.card.number,card.number)
  await denied(await preview(token),404,'NOT_FOUND')
  await denied(await request('/'+card.id+'/invitations/revoke',post(owner,{expectedInvitationId:oldId})),409,'INVITATION_CHANGED')
  const newToken=new URL(issued.credentials.link).hash.slice(1)
  const active=await preview(newToken);assert.equal(active.status,200)
  for(let i=0;i<2;i++){
    const r=await request('/'+card.id+'/invitations/revoke',post(owner,{expectedInvitationId:issued.card.invitation.id.toUpperCase()}))
    assert.equal(r.status,200);assert.equal(cardDto.parse((await r.json()).card).invitation.status,'REVOKED')
  }
  await denied(await preview(newToken),404,'NOT_FOUND')
})
test('DB rejects immutable invitation updates; expired pair is unavailable, replaceable',async()=>{
  await db.query('SAVEPOINT deny_mutation')
  await assert.rejects(db.query("UPDATE client_invitations SET expires_at=expires_at+interval '1 hour' WHERE id=$1",[card.invitation.id]))
  await db.query('ROLLBACK TO SAVEPOINT deny_mutation')
  const id=randomUUID(),invite=randomUUID(),token=Buffer.alloc(32,121).toString('base64url')
  await db.query('INSERT INTO client_cards(id,owner_psychologist_id,number,client_create_request_id,protocol_version_id,stage_id) VALUES($1,$2,3,$3,$4,$5)',[id,owner.id,randomUUID(),own.versionId,own.stages[0]!.id])
  await db.query("INSERT INTO client_invitations(id,card_id,generation,token_hash,code_hash,created_at,expires_at) VALUES($1,$2,1,$3,$4,now()-interval '73 hours',now()-interval '1 hour')",[invite,id,invitationTokenHash(token),Buffer.alloc(32,1)])
  await denied(await preview(token),404,'NOT_FOUND')
  const existing=await request('/'+id,{headers:headers(owner)});assert.equal(cardDto.parse((await existing.json()).card).invitation.status,'EXPIRED')
  const replaced=await request('/'+id+'/invitations/reissue',post(owner,{expectedInvitationId:invite}))
  assert.equal(replaced.status,201);assert.equal(issueDto.parse(await replaced.json()).card.invitation.status,'ACTIVE')
})
test('two real transactions serialize per-owner numbering and replay in disposable schema',async()=>{
  const name='card_race_'+randomUUID().replaceAll('-','')
  assert.match(name,/^card_race_[a-f0-9]{32}$/)
  const a=await pool.connect(),b=await pool.connect()
  let created=false,pending:Promise<unknown>|undefined
  try{
    await verify(a);await verify(b)
    await a.query('CREATE SCHEMA "'+name+'"');created=true
    await a.query('SET search_path TO "'+name+'"')
    await b.query('SET search_path TO "'+name+'"')
    assert.equal((await a.query('SELECT current_schema() schema')).rows[0].schema,name)
    assert.equal((await b.query('SELECT current_schema() schema')).rows[0].schema,name)
    // Identical reviewed card migration in a disposable schema; neutral minimal protocol dependencies.
    await a.query(`CREATE TABLE users(id uuid PRIMARY KEY);
      CREATE TABLE protocol_templates(id uuid PRIMARY KEY,scope text,owner_psychologist_id uuid);
      CREATE TABLE protocol_versions(id uuid PRIMARY KEY,template_id uuid,version_number int,title text,published_at timestamptz);
      CREATE TABLE protocol_stages(id uuid PRIMARY KEY,version_id uuid,title text,UNIQUE(version_id,id));`)
    const migrationPath='../migrations/1797682128551_create-client-cards-invitations.mjs'
    const migration=await import(migrationPath) as {up(pgm:{sql(s:string):void}):void}
    let sql='';migration.up({sql(s){sql=s}});assert.ok(sql)
    await a.query(sql)
    const identityMigrationPath='../migrations/1797682128552_create-client-identity.mjs'
    const identityMigration=await import(identityMigrationPath) as {up(pgm:{sql(s:string):void}):void}
    sql='';identityMigration.up({sql(s){sql=s}});assert.ok(sql);await a.query(sql)
    const actor=randomUUID(),template=randomUUID(),version=randomUUID(),stage=randomUUID()
    await a.query('INSERT INTO users VALUES($1)',[actor])
    await a.query("INSERT INTO protocol_templates VALUES($1,'PERSONAL',$2)",[template,actor])
    await a.query("INSERT INTO protocol_versions VALUES($1,$2,1,'Synthetic race',now())",[version,template])
    await a.query("INSERT INTO protocol_stages VALUES($1,$2,'Synthetic stage')",[stage,version])
    await a.query('BEGIN ISOLATION LEVEL READ COMMITTED')
    const pid=(await b.query('SELECT pg_backend_pid() AS pid')).rows[0].pid
    await b.query('BEGIN ISOLATION LEVEL READ COMMITTED')
    await b.query("SET LOCAL lock_timeout='5s'")
    const input={protocolVersionId:version,stageId:stage,clientRequestId:randomUUID()}
    const first=await clientCardRepository(a).create(actor,input)
    assert.equal(first.card.number,1)
    const second=clientCardRepository(b).create(actor,{...input,clientRequestId:randomUUID()})
    pending=second;void second.catch(()=>undefined)
    let blocked=false
    for(let i=0;i<25;i++){
      const wait=(await a.query('SELECT wait_event_type FROM pg_stat_activity WHERE pid=$1',[pid])).rows[0]
      if(wait?.wait_event_type==='Lock'){blocked=true;break}
      await new Promise(resolve=>setTimeout(resolve,50))
    }
    assert.equal(blocked,true,'second writer must wait on owner row lock')
    await a.query('COMMIT')
    const result=await second;pending=undefined
    assert.equal(result.card.number,2)
    await b.query('COMMIT')
    await b.query('BEGIN')
    await assert.rejects(clientCardRepository(b).create(actor,input),{message:'CARD_ALREADY_CREATED'})
    await b.query('ROLLBACK')
    assert.equal((await a.query('SELECT count(*)::int n FROM client_cards')).rows[0].n,2)
    assert.equal((await a.query('SELECT count(*)::int n FROM client_invitations')).rows[0].n,2)
    const waitBlocked=async()=>{
      for(let i=0;i<60;i++){
        await a.query('SELECT pg_stat_clear_snapshot()')
        const wait=(await a.query('SELECT wait_event_type FROM pg_stat_activity WHERE pid=$1',[pid])).rows[0]
        if(wait?.wait_event_type==='Lock')return
        await new Promise(resolve=>setTimeout(resolve,50))
      }
      assert.fail('Second transaction did not reach expected lock')
    }
    const pass='Synthetic race password'
    const firstToken=new URL(first.credentials.link).hash.slice(1)
    await a.query('BEGIN')
    const setup=await clientIdentityRepository(a).prepare(firstToken,first.credentials.code)
    assert.ok(!('failure' in setup))
    await a.query('COMMIT')
    await a.query('BEGIN');await b.query('BEGIN')
    const accept={code:first.credentials.code,setupToken:setup.setupToken,pseudonym:'Race alias',password:pass}
    const winner=await clientIdentityRepository(a).acceptNew(firstToken,accept)
    assert.ok(!('failure' in winner))
    const loser=clientIdentityRepository(b).acceptNew(firstToken,accept)
    pending=loser;void loser.catch(()=>undefined)
    await waitBlocked();await a.query('COMMIT')
    assert.deepEqual(await loser,{failure:'INVITATION_UNAVAILABLE'});pending=undefined
    await b.query('COMMIT')
    assert.equal((await a.query('SELECT count(*)::int n FROM client_accounts')).rows[0].n,1)
    assert.equal((await a.query('SELECT count(*)::int n FROM client_memberships')).rows[0].n,1)

    // Two same-login successes serialize on persistent throttle row, no deleted-row race.
    await a.query('BEGIN');await b.query('BEGIN')
    const firstLogin=await clientIdentityRepository(a).login(setup.login,pass,undefined)
    assert.ok(!('failure' in firstLogin))
    const secondLogin=clientIdentityRepository(b).login(setup.login,pass,undefined)
    pending=secondLogin;void secondLogin.catch(()=>undefined)
    await waitBlocked();await a.query('COMMIT')
    const secondLogged=await secondLogin;pending=undefined;assert.ok(!('failure' in secondLogged))
    await b.query('COMMIT')
    // Recovery races consume the old recovery code once and revoke all existing sessions.
    await a.query('BEGIN');await b.query('BEGIN')
    const newPass='Synthetic new race password'
    const recovered=await clientIdentityRepository(a).recover(setup.login,setup.recoveryCode,newPass)
    assert.ok(!('failure' in recovered))
    const staleRecovery=clientIdentityRepository(b).recover(setup.login,setup.recoveryCode,'Synthetic losing password')
    pending=staleRecovery;void staleRecovery.catch(()=>undefined)
    await waitBlocked();await a.query('COMMIT')
    assert.deepEqual(await staleRecovery,{failure:'INVALID_CREDENTIALS'});pending=undefined
    await b.query('COMMIT')
    assert.deepEqual(await clientIdentityRepository(a).me(firstLogin.token),{failure:'UNAUTHENTICATED'})
    assert.deepEqual(await clientIdentityRepository(a).me(secondLogged.token),{failure:'UNAUTHENTICATED'})

    // Stale existing-account acceptance waits for card lock; revoke session
    // while waiting; no wrong-code counter must be incremented.
    await a.query('BEGIN')
    const current=await clientIdentityRepository(a).login(setup.login,newPass,undefined)
    assert.ok(!('failure' in current));await a.query('COMMIT')
    const secondToken=new URL(result.credentials.link).hash.slice(1)
    await a.query('BEGIN');await b.query('BEGIN')
    await a.query('SELECT id FROM client_cards WHERE id=$1 FOR UPDATE',[result.card.id])
    const wrong=(result.credentials.code[0]==='A'?'B':'A')+result.credentials.code.slice(1)
    const staleAttach=clientIdentityRepository(b).acceptExisting(secondToken,wrong,'No membership',current.token,current.data.client.id)
    pending=staleAttach;void staleAttach.catch(()=>undefined)
    await waitBlocked()
    assert.deepEqual(await clientIdentityRepository(a).logout(current.token,current.data.client.id),{ok:true})
    await a.query('COMMIT')
    assert.deepEqual(await staleAttach,{failure:'UNAUTHENTICATED'});pending=undefined
    await b.query('COMMIT')
    assert.equal((await a.query('SELECT failed_code_attempts FROM client_invitations WHERE id=$1',[result.card.invitation.id])).rows[0].failed_code_attempts,0)
  }finally{
    await a.query('ROLLBACK')
    if(pending)await pending.catch(()=>undefined)
    await b.query('ROLLBACK')
    await a.query('RESET search_path');await b.query('RESET search_path')
    if(created){
      assert.match(name,/^card_race_[a-f0-9]{32}$/)
      const tableNames=(await a.query('SELECT tablename FROM pg_tables WHERE schemaname=$1 ORDER BY tablename',[name])).rows.map(r=>r.tablename)
      assert.ok(tableNames.every(table=>['users','protocol_templates','protocol_versions','protocol_stages','client_cards','client_invitations','client_login_reservations','client_accounts','client_memberships','client_sessions','client_invitation_setups','client_credential_throttles'].includes(table)))
      await a.query('DROP SCHEMA "'+name+'" CASCADE')
      assert.equal((await a.query('SELECT to_regnamespace($1) AS schema',[name])).rows[0].schema,null)
    }
    a.release();b.release()
  }
})