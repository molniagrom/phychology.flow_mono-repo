import {createHmac,randomBytes,timingSafeEqual} from 'node:crypto'
import * as argon2 from 'argon2'
import type {PoolClient} from 'pg'
import {pool} from '../../db/pool.js'
import {AuthError} from './auth.errors.js'
import {hashSessionToken,isSessionToken,newSessionToken} from './session.js'
import {deadline,effectiveLocked,lockQueries,type LockMode,type LockRow} from './psych-lock.repository.js'
const devKey=randomBytes(32)
function key(){const value=process.env.PSYCH_LOCK_CHALLENGE_KEY;if(value&&/^[a-f0-9]{64}$/i.test(value))return Buffer.from(value,'hex')
  if(!value&&['development','test'].includes(process.env.NODE_ENV??''))return devKey
  throw new Error('Psychologist lock challenge key unavailable')}
export function validatePsychLockConfiguration(){key()}
const generation=(r:LockRow)=>r.generation??'idle:'+r.lastActivityAt.toISOString()+':'+r.revision
function challenge(r:LockRow,hash:string,expires=Math.floor(r.now.getTime()/1000)+120){
  const prefix=String(expires),sig=createHmac('sha256',key()).update(JSON.stringify(['psych-lock-v1',r.id,hash,generation(r),prefix])).digest('base64url')
  return prefix+'.'+sig
}
function validChallenge(r:LockRow,hash:string,value:string){
  if(!/^\d{10,12}\.[A-Za-z0-9_-]{43}$/.test(value))return false
  const expires=Number(value.split('.')[0])
  if(!Number.isSafeInteger(expires)||expires<=Math.floor(r.now.getTime()/1000)||expires>Math.floor(r.now.getTime()/1000)+120)return false
  const expected=challenge(r,hash,expires)
  return expected.length===value.length&&timingSafeEqual(Buffer.from(expected),Buffer.from(value))
}
export function state(r:LockRow,hash:string){
  if(effectiveLocked(r))return {state:'LOCKED' as const,serverNow:r.now.toISOString(),mode:r.mode,lockedAt:r.lockedAt?.toISOString()??null,idleDeadline:null,lockChallenge:challenge(r,hash)}
  return {state:'UNLOCKED' as const,serverNow:r.now.toISOString(),mode:r.mode,lockedAt:null,idleDeadline:deadline(r)?.toISOString()??null,lockChallenge:null}
}
const unauth=()=>new AuthError(401,'UNAUTHENTICATED','Authentication required')
const locked=()=>new AuthError(423,'SESSION_LOCKED','Session locked')
const stale=()=>new AuthError(409,'LOCK_CHALLENGE_INVALID','Lock challenge unavailable')
const sessionChanged=()=>new AuthError(409,'SESSION_CHANGED','Session changed')
function hash(token:unknown){if(!isSessionToken(token))throw unauth();return hashSessionToken(token)}
function ownerCheck(r:LockRow|undefined,owner:string){if(!r)throw unauth();if(r.userId!==owner)throw sessionChanged();return r}
export async function authorizePsychSession(db:PoolClient,token:unknown,owner:string){
  const r=ownerCheck(await lockQueries(db).lockedRead(hash(token)),owner)
  if(effectiveLocked(r))throw locked()
  return r
}
export async function authorizePsychHash(db:PoolClient,tokenHash:string,owner:string){
  const r=ownerCheck(await lockQueries(db).lockedRead(tokenHash),owner)
  if(effectiveLocked(r))throw locked()
  return true
}
async function tx<T>(work:(db:PoolClient)=>Promise<T>){
  const db=await pool.connect();let discard=false
  try{await db.query('BEGIN');await db.query("SET LOCAL lock_timeout='5s'");await db.query("SET LOCAL statement_timeout='10s'")
    const result=await work(db);if((await db.query('COMMIT')).command!=='COMMIT')throw Error('Lock transaction unavailable');return result
  }catch(error){try{await db.query('ROLLBACK')}catch{discard=true}throw error}finally{db.release(discard)}
}
export async function middlewareSession(token:unknown){
  const h=hash(token),db=await pool.connect()
  try{const r=await lockQueries(db).read(h);if(!r)throw unauth();if(effectiveLocked(r))throw locked()
  return {id:r.userId,displayName:r.displayName,email:r.email,role:'PSYCHOLOGIST' as const}}finally{db.release()}
}
export function lockService(db:PoolClient){
  const q=lockQueries(db)
  return {
    async me(token:unknown,owner:string){const r=await authorizePsychSession(db,token,owner);return {id:r.userId,displayName:r.displayName,email:r.email,role:'PSYCHOLOGIST' as const}},
    async read(token:unknown,expectedOwner?:string){const h=hash(token),r=await q.read(h);if(!r)throw unauth();if(expectedOwner!==undefined&&r.userId!==expectedOwner)throw sessionChanged();return state(r,h)},
    async getSettings(token:unknown,owner:string){const r=await authorizePsychSession(db,token,owner);return {autoLockMode:r.mode,revision:r.revision}},
    async patchSettings(token:unknown,owner:string,revision:number,mode:LockMode){
      const h=hash(token),r=ownerCheck(await q.lockedRead(h,true,true),owner)
      if(effectiveLocked(r))throw locked()
      if(r.revision!==revision)throw new AuthError(409,'SETTINGS_CONFLICT','Settings changed')
      if(r.mode!==mode)await q.policy(r,mode)
      return {autoLockMode:mode,revision:r.mode===mode?r.revision:r.revision+1}
    },
    async lock(token:unknown,owner:string){const h=hash(token),r=ownerCheck(await q.lockedRead(h,true),owner);await q.latch(r);const current=await q.read(h);if(!current)throw unauth();return state(current,h)},
    async activity(token:unknown,owner:string){const h=hash(token),r=ownerCheck(await q.lockedRead(h,true),owner);if(effectiveLocked(r))throw locked();await q.touch(r);const current=await q.read(h);if(!current)throw unauth();return state(current,h)},
  }
}
export const runLock=<T>(work:(service:ReturnType<typeof lockService>)=>Promise<T>)=>tx(db=>work(lockService(db)))
let concurrentKdf=0
const accounts=new Map<string,{count:number;until:number}>()
function throttleAccount(id:string,now:number){
  for(const [key,value] of accounts)if(value.until<=now)accounts.delete(key)
  const value=accounts.get(id)
  if(value&&value.count>=8||!value&&accounts.size>=10000)throw new AuthError(429,'RATE_LIMITED','Too many requests')
  if(value)value.count++;else accounts.set(id,{count:1,until:now+60000})
}
export async function unlock(token:unknown,proof:string,password:string){
  const h=hash(token)
  const original=await tx(async db=>lockQueries(db).read(h))
  if(!original||!effectiveLocked(original)||!validChallenge(original,h,proof))throw stale()
  throttleAccount(original.userId,original.now.getTime())
  if(concurrentKdf>=4)throw new AuthError(429,'RATE_LIMITED','Too many requests')
  concurrentKdf++
  let correct=false
  try{correct=await argon2.verify(original.passwordHash,password)}finally{concurrentKdf--}
  if(!correct)throw new AuthError(401,'INVALID_CREDENTIALS','Invalid credentials')
  return tx(async db=>{
    const q=lockQueries(db),current=await q.lockedRead(h,true,false,true)
    if(!current||current.id!==original.id||current.passwordHash!==original.passwordHash||!effectiveLocked(current)||!validChallenge(current,h,proof))throw stale()
    const raw=newSessionToken(),newHash=hashSessionToken(raw)
    await q.rotate(current,newHash)
    const next=await q.read(newHash);if(!next)throw stale()
    return {token:raw,expiresAt:next.expiresAt,state:state(next,newHash)}
  })
}
