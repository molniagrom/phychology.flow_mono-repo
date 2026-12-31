import {authorizePsychSession} from '../auth/psych-lock.service.js'
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto'
import type { Pool, PoolClient } from 'pg'

type CreateInput = { protocolVersionId: string; stageId: string; clientRequestId: string }
type Page = { page: number; limit: number }
type Invitation = { id: string; status: 'ACTIVE'|'REVOKED'|'EXPIRED'|'CONSUMED'; createdAt: string; expiresAt: string; revokedAt: string|null; consumedAt:string|null }
export type ClientCard = { id:string; number:number; createdAt:string; protocolVersionId:string; protocolVersionNumber:number; protocolTitle:string; stageId:string; stageTitle:string; pseudonym:string|null; invitation:Invitation }
export class CardError extends Error {
  constructor(public readonly code:'NOT_FOUND'|'CARD_ALREADY_CREATED'|'INVITATION_CHANGED') { super(code) }
}
const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
export function canonicalToken(token: unknown): token is string {
  return typeof token==='string' && /^[A-Za-z0-9_-]{43}$/.test(token) &&
    Buffer.from(token,'base64url').toString('base64url')===token
}
export function invitationTokenHash(token: string): Buffer {
  return createHash('sha256').update('client-invitation-token-v1\0').update(Buffer.from(token,'base64url')).digest()
}
export function invitationCodeHash(token:string,code:string):Buffer { return createHmac('sha256',Buffer.from(token,'base64url')).update('client-invitation-code-v1\0').update(code).digest() }
function issueSecrets() {
  const token=randomBytes(32).toString('base64url')
  const code=Array.from(randomBytes(12),byte=>alphabet.charAt(byte&31)).join('')
  return {token,code,tokenHash:invitationTokenHash(token),
    codeHash:invitationCodeHash(token,code)}
}
function trustedOrigin() {
  const configured=process.env.APP_ORIGIN
  if(!configured) throw new Error('Invite origin not configured')
  const url=new URL(configured)
  const local=['localhost','127.0.0.1','[::1]'].includes(url.hostname)
  if(url.origin!==configured || !(url.protocol==='https:' || (url.protocol==='http:' && local && process.env.NODE_ENV!=='production'))) {
    throw new Error('Invite origin must be canonical HTTPS or local development HTTP')
  }
  return url.origin
}
const projection = `
  SELECT c.id,c.number,c.created_at AS "createdAt",c.protocol_version_id AS "protocolVersionId",
    v.version_number AS "protocolVersionNumber",v.title AS "protocolTitle",
    c.stage_id AS "stageId",s.title AS "stageTitle",m.pseudonym,
    jsonb_build_object('id',i.id,'status',CASE WHEN i.consumed_at IS NOT NULL THEN 'CONSUMED' WHEN i.revoked_at IS NOT NULL THEN 'REVOKED'
      WHEN i.expires_at<=statement_timestamp() THEN 'EXPIRED' ELSE 'ACTIVE' END,
      'createdAt',i.created_at,'expiresAt',i.expires_at,'revokedAt',i.revoked_at,'consumedAt',i.consumed_at) AS invitation
  FROM client_cards c JOIN protocol_versions v ON v.id=c.protocol_version_id
  JOIN protocol_stages s ON s.id=c.stage_id AND s.version_id=c.protocol_version_id
  LEFT JOIN client_memberships m ON m.card_id=c.id
  JOIN LATERAL (SELECT * FROM client_invitations WHERE card_id=c.id ORDER BY generation DESC LIMIT 1) i ON true
`
type Row=Omit<ClientCard,'createdAt'> & {createdAt:Date}
function dto(row:Row):ClientCard {
  return {...row,createdAt:row.createdAt.toISOString(),invitation:{
    ...row.invitation,createdAt:new Date(row.invitation.createdAt).toISOString(),
    expiresAt:new Date(row.invitation.expiresAt).toISOString(),
    revokedAt:row.invitation.revokedAt===null?null:new Date(row.invitation.revokedAt).toISOString(),
    consumedAt:row.invitation.consumedAt===null?null:new Date(row.invitation.consumedAt).toISOString(),
  }}
}
/** Caller owns transaction. Actor is authenticated by route; database role is shared, not RLS. */
export function clientCardRepository(client: PoolClient) {
  async function get(owner:string,id:string):Promise<ClientCard> {
    const result=await client.query<Row>(projection+' WHERE c.owner_psychologist_id=$1 AND c.id=$2',[owner,id])
    if(!result.rows[0])throw new CardError('NOT_FOUND')
    return dto(result.rows[0])
  }
  async function issue(cardId:string,generation:number) {
    const origin=trustedOrigin()
    const secret=issueSecrets()
    await client.query(`INSERT INTO client_invitations (id,card_id,generation,token_hash,code_hash,created_at,expires_at)
      SELECT $1,$2,$3,$4,$5,t,t+interval '72 hours' FROM (SELECT clock_timestamp() AS t) AS issued`,
    [randomUUID(),cardId,generation,secret.tokenHash,secret.codeHash])
    return {link:origin+'/invite#'+secret.token,code:secret.code}
  }
  async function currentLocked(owner:string,cardId:string,expectedInvitationId:string) {
    const locked=await client.query('SELECT id FROM client_cards WHERE owner_psychologist_id=$1 AND id=$2 FOR UPDATE',[owner,cardId])
    if(!locked.rowCount)throw new CardError('NOT_FOUND')
    const result=await client.query<{id:string;generation:number;revoked_at:Date|null;consumed_at:Date|null}>(
      'SELECT id,generation,revoked_at,consumed_at FROM client_invitations WHERE card_id=$1 ORDER BY generation DESC LIMIT 1',[cardId])
    const current=result.rows[0]
    if(!current || current.id!==expectedInvitationId.toLowerCase() || current.consumed_at!==null)throw new CardError('INVITATION_CHANGED')
    return current
  }
  return {
    authorizePsych:(token:unknown,owner:string)=>authorizePsychSession(client,token,owner),
    get,
    async list(owner:string,{page,limit}:Page) {
      const result=await client.query<{total:number;items:Row[]}>(`
        WITH accessible AS MATERIALIZED (${projection} WHERE c.owner_psychologist_id=$1),
        page_rows AS (SELECT * FROM accessible ORDER BY number DESC LIMIT $2 OFFSET $3)
        SELECT (SELECT count(*)::int FROM accessible) AS total,
          COALESCE(jsonb_agg(to_jsonb(page_rows) ORDER BY number DESC),'[]'::jsonb) AS items
        FROM page_rows`,[owner,limit,(page-1)*limit])
      const row=result.rows[0]!
      return {items:row.items.map(item=>dto({...item,createdAt:new Date(item.createdAt)})),page,limit,total:row.total}
    },
    async create(owner:string,input:CreateInput) {
      // Serializes number assignment and duplicate client request IDs at READ COMMITTED.
      const lock=await client.query('SELECT id FROM users WHERE id=$1 FOR UPDATE',[owner])
      if(!lock.rowCount)throw new CardError('NOT_FOUND')
      const replay=await client.query('SELECT 1 FROM client_cards WHERE owner_psychologist_id=$1 AND client_create_request_id=$2',[owner,input.clientRequestId])
      if(replay.rowCount)throw new CardError('CARD_ALREADY_CREATED')
      const valid=await client.query(`SELECT 1 FROM protocol_versions v JOIN protocol_templates t ON t.id=v.template_id
        JOIN protocol_stages s ON s.version_id=v.id AND s.id=$3
        WHERE v.id=$2 AND v.published_at IS NOT NULL
        AND (t.scope='GLOBAL' OR (t.scope='PERSONAL' AND t.owner_psychologist_id=$1))`,[owner,input.protocolVersionId,input.stageId])
      if(!valid.rowCount)throw new CardError('NOT_FOUND')
      const id=randomUUID()
      await client.query(`INSERT INTO client_cards (id,owner_psychologist_id,number,client_create_request_id,protocol_version_id,stage_id)
        SELECT $1,$2,COALESCE(max(number),0)+1,$3,$4,$5 FROM client_cards WHERE owner_psychologist_id=$2`,
      [id,owner,input.clientRequestId,input.protocolVersionId,input.stageId])
      const credentials=await issue(id,1)
      return {card:await get(owner,id),credentials}
    },
    async revoke(owner:string,id:string,expected:string) {
      const previous=await currentLocked(owner,id,expected)
      if(previous.revoked_at===null) await client.query('UPDATE client_invitations SET revoked_at=clock_timestamp() WHERE id=$1',[previous.id])
      const pending=(await client.query<{login:string}>('DELETE FROM client_invitation_setups WHERE invitation_id=$1 RETURNING login',[previous.id])).rows[0]
      if(pending)await client.query('DELETE FROM client_login_reservations WHERE login=$1 AND NOT EXISTS(SELECT 1 FROM client_accounts WHERE login=$1)',[pending.login])
      return {card:await get(owner,id)}
    },
    async reissue(owner:string,id:string,expected:string) {
      const previous=await currentLocked(owner,id,expected)
      if(previous.revoked_at===null) await client.query('UPDATE client_invitations SET revoked_at=clock_timestamp() WHERE id=$1',[previous.id])
      const pending=(await client.query<{login:string}>('DELETE FROM client_invitation_setups WHERE invitation_id=$1 RETURNING login',[previous.id])).rows[0]
      if(pending)await client.query('DELETE FROM client_login_reservations WHERE login=$1 AND NOT EXISTS(SELECT 1 FROM client_accounts WHERE login=$1)',[pending.login])
      const credentials=await issue(id,previous.generation+1)
      return {card:await get(owner,id),credentials}
    },
    async preview(token:string) {
      if(!canonicalToken(token))return false
      const result=await client.query('SELECT 1 FROM client_invitations WHERE token_hash=$1 AND revoked_at IS NULL AND consumed_at IS NULL AND failed_code_attempts<5 AND expires_at>statement_timestamp()',[invitationTokenHash(token)])
      return Boolean(result.rowCount)
    }
  }
}
export type ClientCardRepository=ReturnType<typeof clientCardRepository>
export async function withClientCardTransaction<T>(pool:Pool,work:(repo:ClientCardRepository)=>Promise<T>):Promise<T>{
  const client=await pool.connect()
  let discard=false
  try {
    await client.query('BEGIN ISOLATION LEVEL READ COMMITTED')
    await client.query("SET LOCAL lock_timeout='5s'")
    await client.query("SET LOCAL statement_timeout='10s'")
    const result=await work(clientCardRepository(client))
    if((await client.query('COMMIT')).command!=='COMMIT')throw new Error('Card transaction did not commit')
    return result
  } catch(error) {
    try{await client.query('ROLLBACK')}catch{discard=true}
    throw error
  } finally { client.release(discard) }
}