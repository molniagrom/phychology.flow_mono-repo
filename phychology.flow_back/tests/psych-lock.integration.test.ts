import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {createServer,type Server} from 'node:http'
import {test,after} from 'node:test'
import {pool} from '../src/db/pool.js'
import {auditPool,auditService} from '../src/modules/audit/audit.service.js'
import {createApp} from '../src/app.js'
import {authorizePsychSession} from '../src/modules/auth/psych-lock.service.js'
import {hashSessionToken} from '../src/modules/auth/session.js'
const origin=process.env.APP_ORIGIN??''
after(async()=>{await Promise.all([pool.end(),auditPool.end()])})
test('actual session lock OFF/manual, strict neutral bootstrap, exact challenge rotation, timed idle and account policy latch',async()=>{
  assert.equal(process.env.NODE_ENV,'test');const u=new URL(process.env.DATABASE_URL??'')
  assert.equal(u.pathname,'/phychology_flow_test');assert.equal(u.username,'flow_test_app');assert.equal(u.port,'5432');assert.ok(['localhost','127.0.0.1','[::1]'].includes(u.hostname));assert.equal(u.search,'');assert.equal(u.hash,'')
  const db=await pool.connect();let server:Server|undefined,owner:string|undefined
  const requestIds=new Set<string>()
  try{
    const target=(await db.query('SELECT current_database() db,current_user role,host(inet_server_addr()) address,inet_server_port() port')).rows[0]
    assert.equal(target.db,'phychology_flow_test');assert.equal(target.role,'flow_test_app');assert.equal(target.port,5432);assert.ok(['127.0.0.1','::1'].includes(target.address))
    server=createServer(createApp());await new Promise<void>((resolve,reject)=>{server!.once('error',reject);server!.listen(0,'127.0.0.1',resolve)})
    const addr=server.address();assert.ok(addr&&typeof addr!=='string');const base='http://127.0.0.1:'+addr.port+'/api/v1'
    const email='lock-'+randomUUID()+'@example.test',password='Synthetic lock passphrase'
    let cookie=''
    async function request(path:string,body?:unknown,headers:Record<string,string>={},method?:string){
      const response=await fetch(base+path,{method:method??(body===undefined?'GET':'POST'),headers:{Origin:origin,'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{}),...(owner?{'X-Expected-Psychologist-Id':owner}:{}),...headers},body:body===undefined?undefined:JSON.stringify(body)})
      requestIds.add(response.headers.get('X-Request-Id')!);return response
    }
    async function code(response:Response,status:number,error:string){assert.equal(response.status,status);assert.equal((await response.json()).error.code,error)}
    async function login(){const response=await request('/auth/login',{email,password},{Cookie:''});assert.equal(response.status,200);return response.headers.get('Set-Cookie')!.split(';')[0]}
    const registration=await request('/auth/register',{email,password,displayName:'Synthetic lock owner'});assert.equal(registration.status,201);owner=(await registration.json()).user.id
    cookie=await login();const firstCookie=cookie,firstHash=hashSessionToken(cookie.split('=')[1])
    const before=(await db.query('SELECT expires_at,last_activity_at,locked_at FROM auth_sessions WHERE token_hash=$1',[firstHash])).rows[0]
    const settings=await request('/psychologist/settings');assert.equal(settings.status,200);assert.deepEqual(await settings.json(),{autoLockMode:'OFF',revision:1})
    await code(await request('/auth/lock-state',undefined,{'X-Expected-Psychologist-Id':'invalid'}),409,'SESSION_CHANGED')
    await code(await request('/auth/lock-state',undefined,{'X-Expected-Psychologist-Id':randomUUID()}),409,'SESSION_CHANGED')
    const status=await request('/auth/lock-state');assert.equal(status.status,200);const {serverNow,...offStatus}=await status.json();assert.ok(Number.isFinite(Date.parse(serverNow)));assert.deepEqual(offStatus,{state:'UNLOCKED',mode:'OFF',lockedAt:null,idleDeadline:null,lockChallenge:null})
    assert.deepEqual((await db.query('SELECT expires_at,last_activity_at,locked_at FROM auth_sessions WHERE token_hash=$1',[firstHash])).rows[0],before)
    await code(await request('/auth/lock-state',undefined,{'Sec-Fetch-Site':'cross-site'}),403,'ORIGIN_FORBIDDEN')
    await code(await request('/auth/lock',{}, {'X-Expected-Psychologist-Id':randomUUID()}),409,'SESSION_CHANGED')
    const lock=await request('/auth/lock',{});assert.equal(lock.status,200);const locked=await lock.json();assert.equal(locked.state,'LOCKED');assert.ok(locked.lockChallenge)
    assert.deepEqual(Object.keys(locked).sort(),['idleDeadline','lockChallenge','lockedAt','mode','serverNow','state'])
    for(const path of ['/auth/me','/psychologist/settings','/psychologist/dashboard','/psychologist/protocols','/psychologist/test-templates','/psychologist/external-test-links','/psychologist/client-cards','/psychologist/client-cards/'+randomUUID()+'/assignments','/psychologist/client-cards/'+randomUUID()+'/results','/psychologist/external-methods'])
      await code(await request(path),423,'SESSION_LOCKED')
    for(const path of ['/psychologist/protocols','/psychologist/test-templates/drafts','/psychologist/client-cards','/psychologist/external-methods','/psychologist/client-cards/'+randomUUID()+'/assignments'])await code(await request(path,{}),423,'SESSION_LOCKED')
    await code(await request('/auth/activity',{}),423,'SESSION_LOCKED')
    await code(await request('/auth/unlock',{lockChallenge:'bad',password}),409,'LOCK_CHALLENGE_INVALID')
    const bootstrap=await fetch(base+'/auth/lock-state',{headers:{Origin:origin,Cookie:cookie}});requestIds.add(bootstrap.headers.get('X-Request-Id')!);assert.equal(bootstrap.status,200);const challenge=(await bootstrap.json()).lockChallenge
    const wrong=await request('/auth/unlock',{lockChallenge:challenge,password:'Wrong password'});await code(wrong,401,'INVALID_CREDENTIALS');assert.equal(wrong.headers.get('Set-Cookie'),null)
    const unlocked=await request('/auth/unlock',{lockChallenge:challenge,password});assert.equal(unlocked.status,200);cookie=unlocked.headers.get('Set-Cookie')!.split(';')[0];assert.notEqual(cookie,firstCookie)
    const hash=hashSessionToken(cookie.split('=')[1]);assert.equal((await db.query('SELECT expires_at FROM auth_sessions WHERE token_hash=$1',[hash])).rows[0].expires_at.getTime(),before.expires_at.getTime())
    const stale=await request('/auth/unlock',{lockChallenge:challenge,password},{Cookie:firstCookie});await code(stale,409,'LOCK_CHALLENGE_INVALID');assert.equal(stale.headers.get('Set-Cookie'),null)
    assert.equal((await request('/auth/me')).status,200)
    // A delayed successful unlock cookie becomes inert even if logout used its predecessor.
    const independent=await login(),independentHash=hashSessionToken(independent.split('=')[1])
    const families=(await db.query('SELECT token_hash,family_id FROM auth_sessions WHERE token_hash=ANY($1::text[])',[[firstHash,hash,independentHash]])).rows
    const family=(h:string)=>families.find(r=>r.token_hash===h).family_id
    assert.equal(family(firstHash),family(hash));assert.notEqual(family(hash),family(independentHash))
    const predecessorLogout=await request('/auth/logout',{}, {Cookie:firstCookie});assert.equal(predecessorLogout.status,204);assert.equal(predecessorLogout.headers.get('Set-Cookie'),null)
    await code(await request('/auth/me'),401,'UNAUTHENTICATED');assert.equal((await request('/auth/me',undefined,{Cookie:independent})).status,200)
    cookie=independent
    const secondCookie=await login(),secondHash=hashSessionToken(secondCookie.split('=')[1])
    const policy=await request('/psychologist/settings',{expectedRevision:1,autoLockMode:'MIN_1'},{},'PATCH');assert.equal(policy.status,200)
    assert.deepEqual(await policy.json(),{autoLockMode:'MIN_1',revision:2})
    await code(await request('/psychologist/settings',{expectedRevision:1,autoLockMode:'OFF'},{},'PATCH'),409,'SETTINGS_CONFLICT')
    await db.query("UPDATE auth_sessions SET last_activity_at=clock_timestamp()-interval '2 minutes' WHERE token_hash=$1",[secondHash])
    const timed=await request('/auth/lock-state',undefined,{Cookie:secondCookie});assert.equal(timed.status,200);assert.equal((await timed.json()).state,'LOCKED')
    assert.equal((await db.query('SELECT locked_at FROM auth_sessions WHERE token_hash=$1',[secondHash])).rows[0].locked_at,null)
    await code(await request('/auth/activity',{}, {Cookie:secondCookie}),423,'SESSION_LOCKED')
    const off=await request('/psychologist/settings',{expectedRevision:2,autoLockMode:'OFF'},{},'PATCH');assert.equal(off.status,200)
    assert.ok((await db.query('SELECT locked_at FROM auth_sessions WHERE token_hash=$1',[secondHash])).rows[0].locked_at)
    await code(await request('/auth/me',undefined,{Cookie:secondCookie}),423,'SESSION_LOCKED')
    // Hold a legitimate protected transaction and prove manual lock waits on its session share lock.
    await db.query('BEGIN');await authorizePsychSession(db,cookie.split('=')[1],owner!)
    let completed=false;const pending=request('/auth/lock',{}).then(r=>{completed=true;return r})
    await new Promise(resolve=>setTimeout(resolve,100));assert.equal(completed,false);await db.query('COMMIT')
    assert.equal((await pending).status,200);await code(await request('/auth/me'),423,'SESSION_LOCKED')
    const finalState=await (await request('/auth/lock-state')).json()
    const logout=await request('/auth/logout',{});assert.equal(logout.status,204);assert.equal(logout.headers.get('Set-Cookie'),null)
    const afterLogout=await request('/auth/unlock',{lockChallenge:finalState.lockChallenge,password});await code(afterLogout,409,'LOCK_CHALLENGE_INVALID');assert.equal(afterLogout.headers.get('Set-Cookie'),null)
    await code(await request('/auth/lock-state'),401,'UNAUTHENTICATED')
    // Concurrent HTTP responses: whatever operation obtains the family lock first, logout wins access revocation.
    cookie=await login();const racingCookie=cookie;const racingLock=await (await request('/auth/lock',{})).json()
    const [racingUnlock,racingLogout]=await Promise.all([request('/auth/unlock',{lockChallenge:racingLock.lockChallenge,password}),request('/auth/logout',{})])
    assert.equal(racingLogout.status,204);assert.equal(racingLogout.headers.get('Set-Cookie'),null)
    assert.ok([200,409].includes(racingUnlock.status));const successor=racingUnlock.headers.get('Set-Cookie')?.split(';')[0]
    if(successor)await code(await request('/auth/me',undefined,{Cookie:successor}),401,'UNAUTHENTICATED')
    else assert.equal(racingUnlock.status,409)
    await code(await request('/auth/me',undefined,{Cookie:racingCookie}),401,'UNAUTHENTICATED')
  }finally{
    await db.query('ROLLBACK')
    if(server?.listening)await new Promise<void>((resolve,reject)=>server!.close(e=>e?reject(e):resolve()))
    await auditService.flush()
    if(owner){await db.query('DELETE FROM audit_logs WHERE request_id=ANY($1::uuid[])',[[...requestIds]]);await db.query('DELETE FROM auth_sessions WHERE user_id=$1',[owner]);await db.query('DELETE FROM users WHERE id=$1',[owner])}
    db.release()
  }
})
