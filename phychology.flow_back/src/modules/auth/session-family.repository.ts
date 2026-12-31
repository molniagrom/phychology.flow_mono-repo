import type {PoolClient} from 'pg'
/** Caller owns transaction. Lock order: settings, family root, then session rows. */
export async function lockSessionFamily(db:PoolClient,tokenHash:string,expectedOwner?:string){
  const initial=(await db.query<{userId:string;familyId:string}>(`SELECT s.user_id "userId",s.family_id "familyId"
    FROM auth_sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND u.role='PSYCHOLOGIST'
    AND s.expires_at>clock_timestamp()`,[tokenHash])).rows[0]
  if(!initial||expectedOwner!==undefined&&initial.userId!==expectedOwner)return undefined
  if(!(await db.query('SELECT user_id FROM psychologist_settings WHERE user_id=$1 FOR SHARE',[initial.userId])).rowCount)return undefined
  if(!(await db.query('SELECT id FROM auth_sessions WHERE id=$1 AND user_id=$2 AND family_id=id FOR UPDATE',[initial.familyId,initial.userId])).rowCount)return undefined
  const current=(await db.query<{userId:string;familyId:string}>(`SELECT user_id "userId",family_id "familyId" FROM auth_sessions
    WHERE token_hash=$1 AND user_id=$2 AND family_id=$3 AND expires_at>clock_timestamp()`,[tokenHash,initial.userId,initial.familyId])).rows[0]
  return current
}
export async function revokeSessionFamily(db:PoolClient,tokenHash:string,expectedOwner?:string){
  const family=await lockSessionFamily(db,tokenHash,expectedOwner)
  if(!family)return undefined
  await db.query('UPDATE auth_sessions SET revoked_at=clock_timestamp() WHERE user_id=$1 AND family_id=$2 AND revoked_at IS NULL',[family.userId,family.familyId])
  return family.userId
}
