import type {PoolClient} from 'pg'
import {randomUUID} from 'node:crypto'
export const modes=['OFF','MIN_1','MIN_3','MIN_5','MIN_10','MIN_15'] as const
export type LockMode=typeof modes[number]
export type LockRow={id:string;familyId:string;userId:string;displayName:string;email:string;role:string;passwordHash:string;expiresAt:Date;lastActivityAt:Date;lockedAt:Date|null;generation:string|null;mode:LockMode;revision:number;now:Date}
const minutes=(mode:LockMode)=>mode==='OFF'?null:Number(mode.slice(4))
export function deadline(row:LockRow){const n=minutes(row.mode);return n===null?null:new Date(row.lastActivityAt.getTime()+n*60000)}
export function effectiveLocked(row:LockRow){const due=deadline(row);return row.lockedAt!==null||due!==null&&row.now>=due}
export function lockQueries(db:PoolClient){
  const projection=`SELECT s.id,s.family_id "familyId",s.user_id "userId",u.display_name "displayName",u.email_normalized email,u.role,u.password_hash "passwordHash",
    s.expires_at "expiresAt",s.last_activity_at "lastActivityAt",s.locked_at "lockedAt",s.lock_generation generation,
    p.auto_lock_mode mode,p.revision,clock_timestamp() now FROM auth_sessions s JOIN users u ON u.id=s.user_id
    JOIN psychologist_settings p ON p.user_id=u.id WHERE s.token_hash=$1 AND u.role='PSYCHOLOGIST' AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp()`
  return {
    async read(hash:string){return (await db.query<LockRow>(projection,[hash])).rows[0]},
    async lockedRead(hash:string,exclusiveSession=false,exclusivePolicy=false,lockFamily=false){
      const initial=(await db.query<{user_id:string;family_id:string}>('SELECT user_id,family_id FROM auth_sessions WHERE token_hash=$1',[hash])).rows[0]
      if(!initial)return undefined
      const policy=await db.query('SELECT user_id FROM psychologist_settings WHERE user_id=$1 FOR '+(exclusivePolicy?'UPDATE':'SHARE'),[initial.user_id])
      if(!policy.rowCount)return undefined
      if(lockFamily&&!(await db.query('SELECT id FROM auth_sessions WHERE id=$1 AND user_id=$2 AND family_id=id FOR UPDATE',[initial.family_id,initial.user_id])).rowCount)return undefined
      const session=await db.query('SELECT id FROM auth_sessions WHERE token_hash=$1 AND user_id=$2 FOR '+(exclusiveSession?'UPDATE':'SHARE'),[hash,initial.user_id])
      if(!session.rowCount)return undefined
      return (await db.query<LockRow>(projection,[hash])).rows[0]
    },
    async latch(row:LockRow){if(!row.lockedAt)await db.query('UPDATE auth_sessions SET locked_at=clock_timestamp(),lock_generation=$2 WHERE id=$1',[row.id,randomUUID()])},
    async touch(row:LockRow){await db.query('UPDATE auth_sessions SET last_activity_at=clock_timestamp() WHERE id=$1',[row.id])},
    async policy(row:LockRow,mode:LockMode){
      // Policy row already exclusively locked; no protected operation can pass
      // the old policy gate while this transaction changes it.
      const n=minutes(row.mode)
      if(n!==null)await db.query(`UPDATE auth_sessions SET locked_at=clock_timestamp(),lock_generation=gen_random_uuid()
        WHERE user_id=$1 AND revoked_at IS NULL AND expires_at>clock_timestamp() AND locked_at IS NULL
        AND last_activity_at+($2::integer*interval '1 minute')<=clock_timestamp()`,[row.userId,n])
      await db.query('UPDATE psychologist_settings SET auto_lock_mode=$2,revision=revision+1,updated_at=clock_timestamp() WHERE user_id=$1',[row.userId,mode])
      await db.query('UPDATE auth_sessions SET last_activity_at=clock_timestamp() WHERE id=$1 AND locked_at IS NULL',[row.id])
    },
    async rotate(row:LockRow,newHash:string){
      await db.query('UPDATE auth_sessions SET revoked_at=clock_timestamp() WHERE id=$1 AND revoked_at IS NULL',[row.id])
      await db.query('INSERT INTO auth_sessions(id,user_id,token_hash,expires_at,family_id) VALUES($1,$2,$3,$4,$5)',[randomUUID(),row.userId,newHash,row.expiresAt,row.familyId])
    },
  }
}
