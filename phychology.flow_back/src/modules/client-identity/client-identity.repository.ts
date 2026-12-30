import {createHash,randomBytes,randomUUID,timingSafeEqual} from 'node:crypto'
import type {Pool,PoolClient} from 'pg'
import * as argon2 from 'argon2'
import {hashPassword} from '../auth/password.js'
import {canonicalToken,invitationTokenHash,invitationCodeHash} from '../client-cards/client-card.repository.js'

export type ClientDto={client:{id:string;role:'CLIENT';login:string;credentialVersion:number};memberships:{id:string;cardId:string;pseudonym:string;joinedAt:string}[]}
type FailureCode='INVITATION_UNAVAILABLE'|'INVALID_CREDENTIALS'|'UNAUTHENTICATED'|'SESSION_CHANGED'|'CREDENTIALS_CHANGED'|'RATE_LIMITED'
export type Failure={failure:FailureCode}
const fail=(failure:FailureCode):Failure=>({failure})
type Account={id:string;login:string;password_hash:string;recovery_hash:string;credential_version:number}
type Session={id:string;client_id:string;credential_version:number}
type Invite={id:string;card_id:string;code_hash:Buffer;expires_at:Date;revoked_at:Date|null;consumed_at:Date|null;failed_code_attempts:number}
type Setup={login:string;recovery_hash:string;expires_at:Date}
type Action='LOGIN'|'RECOVER'|'ROTATE'
export const COOKIE_NAME='pf_client_session'
export const COOKIE_TTL=24*60*60*1000
export const clientCookieOptions={httpOnly:true,sameSite:'strict',secure:process.env.NODE_ENV==='production',path:'/api/v1/client'} as const
export function canonicalRecovery(value:unknown):value is string {
  return typeof value==='string'&&/^[A-Za-z0-9_-]{22}$/.test(value)&&Buffer.from(value,'base64url').toString('base64url')===value
}
const digest=(domain:string,value:Buffer|string)=>createHash('sha256').update(domain+'\0').update(value).digest()
const sessionHash=(token:string)=>digest('client-session-v1',Buffer.from(token,'base64url'))
const setupHash=(token:string)=>digest('client-invitation-setup-v1',Buffer.from(token,'base64url'))
const loginHash=(login:string)=>digest('client-credential-throttle-v1',login)
const alphabet='0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const newLogin=()=> 'CL-'+Array.from(randomBytes(16),byte=>alphabet.charAt(byte&31)).join('')
let kdfActive=0
class KdfBusy extends Error {}
async function kdf<T>(operation:()=>Promise<T>):Promise<T>{
  if(kdfActive>=4)throw new KdfBusy()
  kdfActive++
  try{return await operation()}finally{kdfActive--}
}
const hash=(value:string)=>kdf(()=>hashPassword(value))
let dummy:Promise<string>|undefined
async function verify(value:string,stored:string|undefined){
  if(!stored){dummy??=hash('synthetic-non-account-dummy-password').catch(error=>{dummy=undefined;throw error});stored=await dummy}
  const digestValue=stored
  return kdf(()=>argon2.verify(digestValue,value))
}
async function recoveryPair(){
  const recoveryCode=randomBytes(16).toString('base64url')
  return {recoveryCode,recoveryHash:await hash(recoveryCode)}
}
export function clientIdentityRepository(db:PoolClient){
  async function account(id:string,lock=false){
    return (await db.query<Account>('SELECT * FROM client_accounts WHERE id=$1'+(lock?' FOR UPDATE':''),[id])).rows[0]
  }
  async function byLogin(login:string){
    return (await db.query<Account>('SELECT * FROM client_accounts WHERE login=$1',[login])).rows[0]
  }
  async function dto(a:Account):Promise<ClientDto>{
    const rows=(await db.query<{id:string;cardId:string;pseudonym:string;joinedAt:Date}>('SELECT id,card_id AS "cardId",pseudonym,joined_at AS "joinedAt" FROM client_memberships WHERE client_id=$1 ORDER BY joined_at,id',[a.id])).rows
    return {client:{id:a.id,role:'CLIENT',login:a.login,credentialVersion:a.credential_version},memberships:rows.map(r=>({...r,joinedAt:r.joinedAt.toISOString()}))}
  }
  async function findSession(token:unknown):Promise<Session|undefined>{
    if(!canonicalToken(token))return undefined
    return (await db.query<Session>(`SELECT s.id,s.client_id,s.credential_version FROM client_sessions s JOIN client_accounts a ON a.id=s.client_id
      WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp() AND s.credential_version=a.credential_version`,[sessionHash(token)])).rows[0]
  }
  async function actor(token:unknown,expected:string|undefined,lock:boolean){
    const initial=await findSession(token)
    if(!initial)return fail('UNAUTHENTICATED')
    if(expected!==undefined&&initial.client_id!==expected)return fail('SESSION_CHANGED')
    const a=await account(initial.client_id,lock)
    const current=await findSession(token)
    if(!a||!current||current.id!==initial.id||current.credential_version!==a.credential_version)return fail('SESSION_CHANGED')
    return {account:a,session:current}
  }
  async function makeSession(a:Account){
    const token=randomBytes(32).toString('base64url')
    await db.query(`INSERT INTO client_sessions(id,client_id,token_hash,credential_version,created_at,expires_at)
      SELECT $1,$2,$3,$4,t,t+interval '24 hours' FROM (SELECT clock_timestamp() AS t) s`,[randomUUID(),a.id,sessionHash(token),a.credential_version])
    return token
  }
  async function revokeAll(id:string){
    await db.query('UPDATE client_sessions SET revoked_at=clock_timestamp() WHERE client_id=$1 AND revoked_at IS NULL',[id])
  }
  async function lockedInvitation(token:string):Promise<Invite|Failure>{
    if(!canonicalToken(token))return fail('INVITATION_UNAVAILABLE')
    const found=(await db.query<{card_id:string}>('SELECT card_id FROM client_invitations WHERE token_hash=$1',[invitationTokenHash(token)])).rows[0]
    if(!found)return fail('INVITATION_UNAVAILABLE')
    await db.query('SELECT id FROM client_cards WHERE id=$1 FOR UPDATE',[found.card_id])
    const i=(await db.query<Invite>(`SELECT * FROM client_invitations WHERE card_id=$1 ORDER BY generation DESC LIMIT 1 FOR UPDATE`,[found.card_id])).rows[0]
    if(!i||i.revoked_at||i.consumed_at||i.failed_code_attempts>=5)return fail('INVITATION_UNAVAILABLE')
    // Recheck the supplied token against the current generation, not an old revoked record.
    const active=await db.query('SELECT 1 FROM client_invitations WHERE id=$1 AND token_hash=$2 AND expires_at>clock_timestamp()',[i.id,invitationTokenHash(token)])
    return active.rowCount?i:fail('INVITATION_UNAVAILABLE')
  }
  async function checkCode(i:Invite,token:string,code:string):Promise<Invite|Failure>{
    if(!timingSafeEqual(i.code_hash,invitationCodeHash(token,code))){
      await db.query('UPDATE client_invitations SET failed_code_attempts=failed_code_attempts+1 WHERE id=$1 AND expires_at>clock_timestamp()',[i.id])
      return fail('INVITATION_UNAVAILABLE')
    }
    return i
  }
  async function validCode(token:string,code:string):Promise<Invite|Failure>{
    const i=await lockedInvitation(token)
    return 'failure' in i?i:checkCode(i,token,code)
  }
  // Cheap non-authoritative preflight avoids Argon while holding a card/invite lock.
  // Every availability, code and setup predicate is repeated under lock before mutation.
  async function preflight(token:string,code:string,challenge?:string){
    if(!canonicalToken(token))return false
    const i=(await db.query<{id:string;code_hash:Buffer}>('SELECT id,code_hash FROM client_invitations WHERE token_hash=$1 AND revoked_at IS NULL AND consumed_at IS NULL AND failed_code_attempts<5 AND expires_at>clock_timestamp()',[invitationTokenHash(token)])).rows[0]
    if(!i||!timingSafeEqual(i.code_hash,invitationCodeHash(token,code)))return false
    if(challenge!==undefined)return Boolean((await db.query('SELECT 1 FROM client_invitation_setups WHERE invitation_id=$1 AND setup_hash=$2 AND expires_at>clock_timestamp()',[i.id,setupHash(challenge)])).rowCount)
    return true
  }
  async function reserveLogin(){
    for(let n=0;n<4;n++){
      const login=newLogin()
      const result=await db.query('INSERT INTO client_login_reservations(login) VALUES($1) ON CONFLICT DO NOTHING',[login])
      if(result.rowCount)return login
    }
    throw new Error('Could not reserve client login')
  }
  async function discardSetup(inviteId:string){
    const old=(await db.query<{login:string}>('DELETE FROM client_invitation_setups WHERE invitation_id=$1 RETURNING login',[inviteId])).rows[0]
    if(old)await db.query('DELETE FROM client_login_reservations WHERE login=$1 AND NOT EXISTS(SELECT 1 FROM client_accounts WHERE login=$1)',[old.login])
  }
  async function consume(i:Invite,a:Account,pseudonym:string){
    // Same parent lock serializes acceptance and psychologist reissue/revoke.
    const consumed=await db.query('UPDATE client_invitations SET consumed_at=clock_timestamp() WHERE id=$1 AND expires_at>clock_timestamp()',[i.id])
    if(!consumed.rowCount)throw new InvitationExpired()
    await db.query('INSERT INTO client_memberships(id,card_id,invitation_id,client_id,pseudonym) VALUES($1,$2,$3,$4,$5)',[randomUUID(),i.card_id,i.id,a.id,pseudonym])
    await discardSetup(i.id)
  }
  async function throttle(action:Action, login:string){
    const key=loginHash(login)
    // UPSERT atomically acquires the per-key row, even if maintenance removed an idle row.
    const row=(await db.query<{blocked:boolean;elapsed:boolean;failed_attempts:number}>(`INSERT INTO client_credential_throttles(action,login_hash) VALUES($1,$2)
      ON CONFLICT(action,login_hash) DO UPDATE SET action=EXCLUDED.action
      RETURNING failed_attempts,COALESCE(blocked_until>clock_timestamp(),false) blocked,
      window_start+interval '15 minutes'<=clock_timestamp() elapsed`,[action,key])).rows[0]!
    if(row.blocked)return {blocked:true as const,key}
    const count=row.elapsed?0:row.failed_attempts
    if(row.elapsed)await db.query('UPDATE client_credential_throttles SET failed_attempts=0,window_start=clock_timestamp(),blocked_until=NULL WHERE action=$1 AND login_hash=$2',[action,key])
    return {blocked:false as const,key,count}
  }
  async function failed(action:Action,key:Buffer,count:number){
    await db.query(`UPDATE client_credential_throttles SET failed_attempts=$3,
      blocked_until=CASE WHEN $3>=5 THEN clock_timestamp()+interval '15 minutes' ELSE NULL END
      WHERE action=$1 AND login_hash=$2`,[action,key,Math.min(5,count+1)])
    return fail('INVALID_CREDENTIALS')
  }
  async function clearThrottle(action:Action,key:Buffer){
    await db.query('UPDATE client_credential_throttles SET failed_attempts=0,window_start=clock_timestamp(),blocked_until=NULL WHERE action=$1 AND login_hash=$2',[action,key])
  }
  async function reset(a:Account,passwordHash:string,recoveryHash:string){
    await db.query('UPDATE client_accounts SET password_hash=$2,recovery_hash=$3,credential_version=credential_version+1,updated_at=clock_timestamp() WHERE id=$1',[a.id,passwordHash,recoveryHash])
    await revokeAll(a.id)
  }
  return {
    async authorizeAssignmentAccess(token:unknown,expected:string|undefined){
      const current=await actor(token,expected,true)
      if('failure' in current)return current
      return expected===undefined?fail('SESSION_CHANGED'):{id:current.account.id}
    },
    async prepare(token:string,code:string){
      const pair=(await preflight(token,code))?await recoveryPair():null
      const i=await validCode(token,code);if('failure' in i)return i
      if(!pair)return fail('INVITATION_UNAVAILABLE')
      await discardSetup(i.id)
      const login=await reserveLogin(),setupToken=randomBytes(32).toString('base64url')
      const result=await db.query<{expires_at:Date}>(`INSERT INTO client_invitation_setups(invitation_id,setup_hash,login,recovery_hash,created_at,expires_at)
        SELECT $1,$2,$3,$4,t,LEAST(t+interval '10 minutes',$5::timestamptz) FROM (SELECT clock_timestamp() AS t) s
        WHERE t<$5::timestamptz RETURNING expires_at`,[i.id,setupHash(setupToken),login,pair.recoveryHash,i.expires_at])
      if(!result.rows[0])throw new InvitationExpired()
      return {setupToken,login,recoveryCode:pair.recoveryCode,expiresAt:result.rows[0].expires_at.toISOString()}
    },
    async acceptNew(token:string,input:{code:string;setupToken:string;pseudonym:string;password:string}){
      const passwordHash=(await preflight(token,input.code,input.setupToken))?await hash(input.password):null
      const i=await validCode(token,input.code);if('failure' in i)return i
      const s=(await db.query<Setup>('SELECT login,recovery_hash,expires_at FROM client_invitation_setups WHERE invitation_id=$1 AND setup_hash=$2 AND expires_at>clock_timestamp() FOR UPDATE',[i.id,setupHash(input.setupToken)])).rows[0]
      if(!s||!passwordHash)return fail('INVITATION_UNAVAILABLE')
      if(!(await db.query('SELECT 1 FROM client_invitation_setups WHERE invitation_id=$1 AND expires_at>clock_timestamp()',[i.id])).rowCount)throw new InvitationExpired()
      const a=(await db.query<Account>('INSERT INTO client_accounts(id,login,password_hash,recovery_hash) VALUES($1,$2,$3,$4) RETURNING *',[randomUUID(),s.login,passwordHash,s.recovery_hash])).rows[0]!
      await consume(i,a,input.pseudonym)
      return {data:await dto(a),token:await makeSession(a)}
    },
    async acceptExisting(token:string,code:string,pseudonym:string,sessionToken:unknown,expected:string){
      // No attempt budget can be consumed under a missing or foreign session.
      const pre=await actor(sessionToken,expected,false);if('failure' in pre)return pre
      const i=await lockedInvitation(token);if('failure' in i)return i
      const current=await actor(sessionToken,expected,true);if('failure' in current)return current
      const checked=await checkCode(i,token,code);if('failure' in checked)return checked
      await consume(checked,current.account,pseudonym)
      return await dto(current.account)
    },
    async login(login:string,password:string,previousToken:unknown){
      const limit=await throttle('LOGIN',login);if(limit.blocked)return fail('RATE_LIMITED')
      const a=await byLogin(login)
      const valid=await verify(password,a?.password_hash)
      if(!a||!valid)return failed('LOGIN',limit.key,limit.count)
      const locked=await account(a.id,true)
      if(!locked||locked.credential_version!==a.credential_version||locked.password_hash!==a.password_hash)return fail('INVALID_CREDENTIALS')
      if(canonicalToken(previousToken))await db.query('UPDATE client_sessions SET revoked_at=clock_timestamp() WHERE client_id=$1 AND token_hash=$2 AND revoked_at IS NULL',[a.id,sessionHash(previousToken)])
      await clearThrottle('LOGIN',limit.key)
      return {data:await dto(locked),token:await makeSession(locked)}
    },
    async me(token:unknown){
      const current=await actor(token,undefined,false)
      return 'failure' in current?current:await dto(current.account)
    },
    async logout(token:unknown,expected:string){
      const current=await actor(token,expected,true);if('failure' in current)return current
      await db.query('UPDATE client_sessions SET revoked_at=clock_timestamp() WHERE id=$1 AND revoked_at IS NULL',[current.session.id])
      return {ok:true}
    },
    async recover(login:string,recoveryCode:string,newPassword:string){
      const limit=await throttle('RECOVER',login);if(limit.blocked)return fail('RATE_LIMITED')
      const a=await byLogin(login)
      const valid=await verify(recoveryCode,a?.recovery_hash)
      if(!a||!valid)return failed('RECOVER',limit.key,limit.count)
      const pair=await recoveryPair(),passwordHash=await hash(newPassword)
      const locked=await account(a.id,true)
      if(!locked||locked.credential_version!==a.credential_version||locked.recovery_hash!==a.recovery_hash)return fail('INVALID_CREDENTIALS')
      await reset(locked,passwordHash,pair.recoveryHash)
      await clearThrottle('RECOVER',limit.key)
      return {recoveryCode:pair.recoveryCode}
    },
    async rotate(token:unknown,expected:string,password:string,expectedVersion:number){
      const initial=await actor(token,expected,false);if('failure' in initial)return initial
      const a=initial.account
      if(a.credential_version!==expectedVersion)return fail('CREDENTIALS_CHANGED')
      const limit=await throttle('ROTATE',a.login);if(limit.blocked)return fail('RATE_LIMITED')
      if(!await verify(password,a.password_hash))return failed('ROTATE',limit.key,limit.count)
      const pair=await recoveryPair()
      const current=await actor(token,expected,true);if('failure' in current)return current
      if(current.account.credential_version!==expectedVersion||current.account.password_hash!==a.password_hash)return fail('CREDENTIALS_CHANGED')
      await reset(current.account,a.password_hash,pair.recoveryHash)
      await clearThrottle('ROTATE',limit.key)
      return {recoveryCode:pair.recoveryCode}
    }
  }
}
class InvitationExpired extends Error {}
export type ClientIdentityRepository=ReturnType<typeof clientIdentityRepository>
export async function withClientIdentityTransaction<T>(pool:Pool,work:(repo:ClientIdentityRepository)=>Promise<T>):Promise<T|Failure>{
  const db=await pool.connect();let discard=false
  try{
    await db.query('BEGIN ISOLATION LEVEL READ COMMITTED')
    await db.query("SET LOCAL lock_timeout='5s'")
    await db.query("SET LOCAL statement_timeout='10s'")
    const value=await work(clientIdentityRepository(db))
    if((await db.query('COMMIT')).command!=='COMMIT')throw new Error('Identity transaction did not commit')
    return value
  }catch(error){
    try{await db.query('ROLLBACK')}catch{discard=true}
    if(error instanceof KdfBusy)return fail('RATE_LIMITED')
    if(error instanceof InvitationExpired)return fail('INVITATION_UNAVAILABLE')
    throw error
  }finally{db.release(discard)}
}