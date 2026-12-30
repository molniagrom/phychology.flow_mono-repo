import assert from 'node:assert/strict'
import {randomUUID,randomBytes} from 'node:crypto'
import {createServer,type Server} from 'node:http'
import {before,after,test} from 'node:test'
import type {PoolClient} from 'pg'
import * as argon2 from 'argon2'
import {createApp} from '../src/app.js'
import {pool} from '../src/db/pool.js'
import {auditPool,auditService} from '../src/modules/audit/audit.service.js'
import {hashSessionToken,newSessionToken} from '../src/modules/auth/session.js'
import {protocolRepository} from '../src/modules/protocols/protocol.repository.js'
import {clientCardRepository} from '../src/modules/client-cards/client-card.repository.js'
import {clientIdentityRepository} from '../src/modules/client-identity/client-identity.repository.js'
import type {CardTransactionRunner} from '../src/modules/client-cards/client-card.routes.js'
import type {ClientIdentityTransactionRunner} from '../src/modules/client-identity/client-identity.routes.js'

const origin=process.env.APP_ORIGIN??'',basePath='/api/v1/client',cardPath='/api/v1/psychologist/client-cards'
const tables=['client_cards','client_invitations','client_login_reservations','client_accounts','client_memberships','client_sessions','client_invitation_setups','client_credential_throttles']
let db:PoolClient,server:Server,url:string,owner:string,other:string,ownerToken:string,otherToken:string
let cardInput:{protocolVersionId:string;stageId:string}
const ids=new Set<string>()
const password='Synthetic passphrase for test',nextPassword='Another synthetic passphrase!'
let login:string,recovery:string,cookie:string,clientId:string,cardId:string,invitationId:string
function guard(){
  assert.equal(process.env.NODE_ENV,'test')
  const u=new URL(process.env.DATABASE_URL??'')
  assert.ok(['postgres:','postgresql:'].includes(u.protocol));assert.ok(['localhost','127.0.0.1','[::1]'].includes(u.hostname))
  assert.equal(u.port,'5432');assert.equal(u.username,'flow_test_app');assert.equal(u.pathname,'/phychology_flow_test');assert.equal(u.search,'');assert.equal(u.hash,'')
}
async function verify(c:PoolClient){assert.deepEqual((await c.query('SELECT current_database() db,current_user role')).rows[0],{db:'phychology_flow_test',role:'flow_test_app'})}
async function fixture(id:string,token:string){
  await db.query("INSERT INTO users(id,email_normalized,display_name,password_hash) VALUES($1,$2,'Synthetic owner','not-a-login-hash')",[id,'client-identity-'+id+'@example.test'])
  await db.query("INSERT INTO auth_sessions(id,user_id,token_hash,expires_at) VALUES($1,$2,$3,now()+interval '1 hour')",[randomUUID(),id,hashSessionToken(token)])
}
async function rollbackOnly<T>(work:()=>Promise<T>){
  await db.query('SAVEPOINT identity_http')
  try{const value=await work();await db.query('RELEASE SAVEPOINT identity_http');return value}
  catch(e){await db.query('ROLLBACK TO SAVEPOINT identity_http');await db.query('RELEASE SAVEPOINT identity_http');throw e}
}
const runCards:CardTransactionRunner=work=>rollbackOnly(()=>work(clientCardRepository(db)))
const runIdentity:ClientIdentityTransactionRunner=work=>rollbackOnly(()=>work(clientIdentityRepository(db)))
before(async()=>{
  guard();db=await pool.connect();await verify(db);for(const t of tables)assert.equal((await db.query('SELECT count(*)::int n FROM '+t)).rows[0].n,0)
  owner=randomUUID();other=randomUUID();ownerToken=newSessionToken();otherToken=newSessionToken()
  await db.query('BEGIN');await fixture(owner,ownerToken);await fixture(other,otherToken);await db.query('COMMIT')
  await db.query('BEGIN')
  const p=await protocolRepository(db).createPublishedProtocol({role:'PSYCHOLOGIST',id:owner},{title:'Neutral synthetic protocol',stageTitles:['First']})
  cardInput={protocolVersionId:p.versionId,stageId:p.stages[0]!.id}
  server=createServer(createApp(undefined,undefined,runCards,runIdentity))
  await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)})
  const addr=server.address();assert.ok(addr&&typeof addr!=='string');url='http://127.0.0.1:'+addr.port
})
after(async()=>{
  try{
    if(server?.listening)await new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve()))
    if(db){
      await db.query('ROLLBACK');await auditService.flush();await verify(db)
      await db.query('BEGIN')
      try{await db.query('DELETE FROM audit_logs WHERE request_id=ANY($1::uuid[])',[[...ids]])
        await db.query('DELETE FROM auth_sessions WHERE user_id=ANY($1::uuid[])',[[owner,other]])
        await db.query('DELETE FROM users WHERE id=ANY($1::uuid[])',[[owner,other]])
        await db.query('COMMIT')
      }catch(e){await db.query('ROLLBACK');throw e}
      for(const t of tables)assert.equal((await db.query('SELECT count(*)::int n FROM '+t)).rows[0].n,0)
    }
  }finally{db?.release();await Promise.all([pool.end(),auditPool.end()])}
})
async function request(path:string,body?:unknown,extra:Record<string,string>={}){
  const response=await fetch(url+path,{method:body===undefined?'GET':'POST',headers:{Origin:origin,'Content-Type':'application/json',...extra},body:body===undefined?undefined:JSON.stringify(body)})
  ids.add(response.headers.get('X-Request-Id')!)
  assert.equal(response.headers.get('Cache-Control'),'no-store')
  assert.equal(response.headers.get('Referrer-Policy'),'no-referrer')
  return response
}
const inviteHeader=(token:string)=>({'X-Invitation-Token':token})
const clientHeader=(value=cookie,id=clientId)=>({Cookie:value,'X-Expected-Client-Id':id})
const psychHeader=(id=owner,token=ownerToken)=>({Cookie:'pf_session='+token,'X-Expected-Psychologist-Id':id})
async function denied(r:Response,status:number,code:string){assert.equal(r.status,status);assert.equal((await r.json()).error.code,code)}
function clientCookie(r:Response){
  const value=r.headers.get('Set-Cookie')??''
  assert.match(value,/^pf_client_session=[A-Za-z0-9_-]{43};/);assert.match(value,/HttpOnly/i);assert.match(value,/SameSite=Strict/i);assert.match(value,/Path=\/api\/v1\/client/)
  return value.split(';')[0]!
}
async function issue(){
  const value=await clientCardRepository(db).create(owner,{...cardInput,clientRequestId:randomUUID()})
  return {...value,token:new URL(value.credentials.link).hash.slice(1)}
}
test('prepare reissues one-time credentials, old setup invalid; new acceptance and ownership',async()=>{
  const issued=await issue();cardId=issued.card.id;invitationId=issued.card.invitation.id
  const wrong=issued.credentials.code[0]==='0'?'1':'0'
  const wrongCode=wrong+issued.credentials.code.slice(1)
  await denied(await request(basePath+'/invitations/prepare',{code:wrongCode},inviteHeader(issued.token)),404,'INVITATION_UNAVAILABLE')
  assert.equal((await db.query('SELECT failed_code_attempts FROM client_invitations WHERE id=$1',[invitationId])).rows[0].failed_code_attempts,1)
  const prepared1=await request(basePath+'/invitations/prepare',{code:issued.credentials.code},inviteHeader(issued.token));assert.equal(prepared1.status,201)
  const old=await prepared1.json()
  const prepared2=await request(basePath+'/invitations/prepare',{code:issued.credentials.code},inviteHeader(issued.token));assert.equal(prepared2.status,201)
  const setup=await prepared2.json();assert.notEqual(setup.setupToken,old.setupToken);assert.notEqual(setup.login,old.login);assert.match(setup.login,/^CL-[0-9A-HJKMNP-TV-Z]{16}$/)
  assert.match(setup.recoveryCode,/^[A-Za-z0-9_-]{22}$/)
  const stored=(await db.query('SELECT setup_hash,recovery_hash FROM client_invitation_setups WHERE invitation_id=$1',[invitationId])).rows[0]
  assert.equal(stored.setup_hash.length,32);assert.ok(await argon2.verify(stored.recovery_hash,setup.recoveryCode))
  await denied(await request(basePath+'/invitations/accept-new',{code:issued.credentials.code,setupToken:old.setupToken,pseudonym:'Fictional',password},inviteHeader(issued.token)),404,'INVITATION_UNAVAILABLE')
  const accepted=await request(basePath+'/invitations/accept-new',{code:issued.credentials.code,setupToken:setup.setupToken,pseudonym:'  Fictional  ',password},inviteHeader(issued.token))
  assert.equal(accepted.status,201);cookie=clientCookie(accepted)
  const result=await accepted.json();clientId=result.client.id;assert.equal(result.client.login,setup.login);assert.equal(result.client.role,'CLIENT');assert.equal(result.client.credentialVersion,1)
  assert.deepEqual(Object.keys(result).sort(),['client','memberships']);assert.equal(result.memberships.length,1);assert.equal(result.memberships[0].pseudonym,'Fictional')
  login=setup.login;recovery=setup.recoveryCode
  assert.equal((await db.query('SELECT count(*)::int n FROM client_invitation_setups WHERE invitation_id=$1',[invitationId])).rows[0].n,0)
  const account=(await db.query('SELECT password_hash,recovery_hash FROM client_accounts WHERE id=$1',[clientId])).rows[0]
  assert.ok(await argon2.verify(account.password_hash,password));assert.ok(await argon2.verify(account.recovery_hash,recovery))
  const session=(await db.query('SELECT token_hash FROM client_sessions WHERE client_id=$1',[clientId])).rows[0];assert.equal(session.token_hash.length,32)
  await denied(await request('/api/v1/client-invitations/preview',undefined,inviteHeader(issued.token)),404,'NOT_FOUND')
  const owned=await request(cardPath+'/'+cardId,undefined,psychHeader());const card=(await owned.json()).card
  assert.equal(card.pseudonym,'Fictional');assert.equal(card.invitation.status,'CONSUMED');assert.ok(card.invitation.consumedAt)
  assert.ok(!JSON.stringify(card).includes(login));assert.ok(!JSON.stringify(card).includes(recovery))
  await denied(await request(cardPath+'/'+cardId,undefined,psychHeader(other,otherToken)),404,'NOT_FOUND')
  await denied(await request(cardPath+'/'+cardId+'/invitations/reissue',{expectedInvitationId:invitationId},psychHeader()),409,'INVITATION_CHANGED')
  await denied(await request(cardPath+'/'+cardId+'/invitations/revoke',{expectedInvitationId:invitationId},psychHeader()),409,'INVITATION_CHANGED')
})
test('client auth is independent and explicit existing-account attach uses current session',async()=>{
  await denied(await request(basePath+'/auth/me',undefined,{Cookie:'pf_session='+ownerToken}),401,'UNAUTHENTICATED')
  await denied(await request(cardPath,undefined,clientHeader()),401,'UNAUTHENTICATED')
  const me=await request(basePath+'/auth/me',undefined,clientHeader());assert.equal(me.status,200);assert.equal((await me.json()).client.id,clientId)
  const next=await issue()
  await denied(await request(basePath+'/invitations/accept-existing',{code:next.credentials.code,pseudonym:'Second'}, {...inviteHeader(next.token),...clientHeader(cookie,randomUUID())}),409,'SESSION_CHANGED')
  const attached=await request(basePath+'/invitations/accept-existing',{code:next.credentials.code,pseudonym:'Second'}, {...inviteHeader(next.token),...clientHeader()})
  assert.equal(attached.status,201);const result=await attached.json();assert.equal(result.client.id,clientId);assert.equal(result.memberships.length,2)
  await denied(await request(basePath+'/invitations/accept-existing',{code:next.credentials.code,pseudonym:'Duplicate'}, {...inviteHeader(next.token),...clientHeader()}),404,'INVITATION_UNAVAILABLE')
  assert.equal((await db.query('SELECT count(*)::int n FROM client_accounts')).rows[0].n,1)
})
test('login and recovery update credentials atomically and revoke all prior client sessions',async()=>{
  const loggedInResponse=await request(basePath+'/auth/login',{login,password})
  assert.equal(loggedInResponse.status,200);const secondCookie=clientCookie(loggedInResponse)
  const oldCookie=cookie
  const wrongRecovery=randomBytes(16).toString('base64url')
  await denied(await request(basePath+'/auth/recover',{login,recoveryCode:wrongRecovery,newPassword:nextPassword}),401,'INVALID_CREDENTIALS')
  const unrelated=await issue(),repo=clientIdentityRepository(db)
  const unrelatedSetup=await repo.prepare(unrelated.token,unrelated.credentials.code)
  assert.ok(!('failure' in unrelatedSetup))
  const unrelatedAccount=await repo.acceptNew(unrelated.token,{code:unrelated.credentials.code,setupToken:unrelatedSetup.setupToken,pseudonym:'Other fictional',password})
  assert.ok(!('failure' in unrelatedAccount))
  const unrelatedCookie='pf_client_session='+unrelatedAccount.token
  const recovered=await request(basePath+'/auth/recover',{login,recoveryCode:recovery,newPassword:nextPassword},{Cookie:unrelatedCookie});assert.equal(recovered.status,200)
  assert.equal(recovered.headers.get('Set-Cookie'),null)
  const unrelatedMe=await request(basePath+'/auth/me',undefined,{Cookie:unrelatedCookie});assert.equal(unrelatedMe.status,200);assert.equal((await unrelatedMe.json()).client.id,unrelatedAccount.data.client.id)
  const newRecovery=(await recovered.json()).recoveryCode;assert.notEqual(newRecovery,recovery)
  await denied(await request(basePath+'/auth/me',undefined,clientHeader(oldCookie)),401,'UNAUTHENTICATED')
  await denied(await request(basePath+'/auth/me',undefined,clientHeader(secondCookie)),401,'UNAUTHENTICATED')
  await denied(await request(basePath+'/auth/recover',{login,recoveryCode:recovery,newPassword:password}),401,'INVALID_CREDENTIALS')
  await denied(await request(basePath+'/auth/login',{login,password}),401,'INVALID_CREDENTIALS')
  const logged=await request(basePath+'/auth/login',{login,password:nextPassword});assert.equal(logged.status,200);cookie=clientCookie(logged)
  assert.equal((await logged.json()).client.credentialVersion,2)
  await denied(await request(basePath+'/auth/recovery/rotate',{password:nextPassword,expectedCredentialVersion:1},clientHeader()),409,'CREDENTIALS_CHANGED')
  const rotated=await request(basePath+'/auth/recovery/rotate',{password:nextPassword,expectedCredentialVersion:2},clientHeader());assert.equal(rotated.status,200)
  assert.notEqual((await rotated.json()).recoveryCode,newRecovery)
  await denied(await request(basePath+'/auth/me',undefined,clientHeader()),401,'UNAUTHENTICATED')
  const psych=await request(cardPath+'/'+cardId,undefined,psychHeader());assert.equal(psych.status,200)
})
test('persistent wrong-code limit commits, locked invite cannot preview or prepare; login throttle persists',async()=>{
  const issued=await issue(),repo=clientIdentityRepository(db)
  const code=(issued.credentials.code.startsWith('A')?'B':'A')+issued.credentials.code.slice(1)
  for(let i=0;i<5;i++)assert.deepEqual(await repo.prepare(issued.token,code),{failure:'INVITATION_UNAVAILABLE'})
  assert.equal((await db.query('SELECT failed_code_attempts FROM client_invitations WHERE id=$1',[issued.card.invitation.id])).rows[0].failed_code_attempts,5)
  assert.equal(await clientCardRepository(db).preview(issued.token),false)
  assert.deepEqual(await repo.prepare(issued.token,issued.credentials.code),{failure:'INVITATION_UNAVAILABLE'})
  const unknown='CL-0000000000000000'
  for(let i=0;i<5;i++)assert.deepEqual(await repo.login(unknown,password,undefined),{failure:'INVALID_CREDENTIALS'})
  assert.deepEqual(await repo.login(unknown,password,undefined),{failure:'RATE_LIMITED'})
  const row=(await db.query("SELECT failed_attempts,blocked_until>clock_timestamp() blocked FROM client_credential_throttles WHERE action='LOGIN' AND failed_attempts=5")).rows[0]
  assert.equal(row.blocked,true)
})
test('reissue/revoke remove pending setup and reservation without touching active account reservation',async()=>{
  const repo=clientIdentityRepository(db),cards=clientCardRepository(db)
  const issued=await issue(),setup=await repo.prepare(issued.token,issued.credentials.code)
  assert.ok(!('failure' in setup))
  const rotated=await cards.reissue(owner,issued.card.id,issued.card.invitation.id)
  assert.equal((await db.query('SELECT count(*)::int n FROM client_invitation_setups WHERE invitation_id=$1',[issued.card.invitation.id])).rows[0].n,0)
  assert.equal((await db.query('SELECT count(*)::int n FROM client_login_reservations WHERE login=$1',[setup.login])).rows[0].n,0)
  const setup2=await repo.prepare(new URL(rotated.credentials.link).hash.slice(1),rotated.credentials.code)
  assert.ok(!('failure' in setup2))
  await cards.revoke(owner,rotated.card.id,rotated.card.invitation.id)
  assert.equal((await db.query('SELECT count(*)::int n FROM client_login_reservations WHERE login=$1',[setup2.login])).rows[0].n,0)
  assert.equal((await db.query('SELECT count(*)::int n FROM client_login_reservations WHERE login=$1',[login])).rows[0].n,1)
})