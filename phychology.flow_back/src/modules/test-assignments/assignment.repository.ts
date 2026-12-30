import {randomUUID} from 'node:crypto'
import type {Pool,PoolClient} from 'pg'
import {clientIdentityRepository} from '../client-identity/client-identity.repository.js'
import {externalHttpsUrl,draftContentSchema,publicationContent} from '../test-templates/test-template.schemas.js'
import type {AssignmentInput,AssignmentPage} from './assignment.schemas.js'

type Availability='NOT_YET_OPEN'|'AVAILABLE_EARLY'|'AVAILABLE'
type Schedule=AssignmentInput['schedule']&{opensOn:string;availability:Availability}
type BuiltInSource={kind:'BUILT_IN';title:string;versionId:string;versionNumber:number;resultVisibility:'FULL'|'AFTER_REVIEW'}
type ExternalSource={kind:'EXTERNAL';title:string;url:string;sourceNote:string}
export type PsychAssignment={id:string;cardId:string;protocolVersionId:string;stageId:string;createdAt:string;schedule:Schedule;source:BuiltInSource|ExternalSource}
export type ClientAssignment={id:string;createdAt:string;schedule:Schedule;source:Omit<BuiltInSource,'resultVisibility'>|Pick<ExternalSource,'kind'|'title'>}
type Row={
 id:string;cardId:string;protocolVersionId:string;stageId:string;createdAt:Date|string;
 firstDate:string;timeZone:string;earlyOpeningDays:number;opensOn:string;availability:Availability;
 kind:'BUILT_IN'|'EXTERNAL';versionId:string|null;versionNumber:number|null;versionTitle:string|null;
 resultVisibility:'FULL'|'AFTER_REVIEW'|null;externalTitle:string|null;externalUrl:string|null;externalSourceNote:string|null;
}
export class AssignmentError extends Error{
  constructor(public readonly code:'NOT_FOUND'|'ASSIGNMENT_CONFLICT'|'ASSIGNMENT_NOT_OPEN'|'VALIDATION_ERROR'|'UNAUTHENTICATED'|'SESSION_CHANGED'){super(code)}
}
const projection=`
  SELECT a.id,a.card_id AS "cardId",a.protocol_version_id AS "protocolVersionId",a.stage_id AS "stageId",a.created_at AS "createdAt",
    to_char(a.first_date,'YYYY-MM-DD') AS "firstDate",a.time_zone AS "timeZone",a.early_opening_days AS "earlyOpeningDays",
    to_char(a.opens_on,'YYYY-MM-DD') AS "opensOn",
    CASE WHEN (statement_timestamp() AT TIME ZONE a.time_zone)::date<a.opens_on THEN 'NOT_YET_OPEN'
         WHEN (statement_timestamp() AT TIME ZONE a.time_zone)::date<a.first_date THEN 'AVAILABLE_EARLY' ELSE 'AVAILABLE' END AS availability,
    a.kind,a.test_version_id AS "versionId",v.version_number AS "versionNumber",v.title AS "versionTitle",
    a.result_visibility AS "resultVisibility",a.external_title AS "externalTitle",a.external_url AS "externalUrl",a.external_source_note AS "externalSourceNote"
  FROM client_test_assignments a LEFT JOIN test_template_versions v ON v.id=a.test_version_id
`
function schedule(r:Row):Schedule{return {mode:'single',total:1,firstDate:r.firstDate,timeZone:r.timeZone,earlyOpeningDays:r.earlyOpeningDays,
  opensOn:r.opensOn,availability:r.availability}}
function psychDto(r:Row):PsychAssignment{
  const source:PsychAssignment['source']=r.kind==='BUILT_IN'
    ?{kind:'BUILT_IN',versionId:r.versionId!,versionNumber:r.versionNumber!,title:r.versionTitle!,resultVisibility:r.resultVisibility!}
    :{kind:'EXTERNAL',title:r.externalTitle!,url:r.externalUrl!,sourceNote:r.externalSourceNote!}
  return {id:r.id,cardId:r.cardId,protocolVersionId:r.protocolVersionId,stageId:r.stageId,createdAt:new Date(r.createdAt).toISOString(),schedule:schedule(r),source}
}
function clientDto(r:Row):ClientAssignment{
  const source:ClientAssignment['source']=r.kind==='BUILT_IN'
    ?{kind:'BUILT_IN',versionId:r.versionId!,versionNumber:r.versionNumber!,title:r.versionTitle!}
    :{kind:'EXTERNAL',title:r.externalTitle!}
  return {id:r.id,createdAt:new Date(r.createdAt).toISOString(),schedule:schedule(r),source}
}
function matches(row:Row,input:AssignmentInput){
  const s=input.schedule
  if(row.firstDate!==s.firstDate||row.timeZone!==s.timeZone||row.earlyOpeningDays!==s.earlyOpeningDays||row.kind!==input.source.kind)return false
  const src=input.source
  return src.kind==='BUILT_IN'?row.versionId===src.versionId&&row.resultVisibility===src.resultVisibility
    :row.externalTitle===src.title&&row.externalUrl===src.url&&row.externalSourceNote===src.sourceNote
}
/** The caller owns one READ COMMITTED transaction; app roles are not DB RLS. */
export function assignmentRepository(db:PoolClient){
  async function verifyOwner(owner:string,cardId:string,lock=false){
    const row=(await db.query<{protocol_version_id:string;stage_id:string}>(`
      SELECT c.protocol_version_id,c.stage_id FROM client_cards c
      JOIN client_memberships m ON m.card_id=c.id JOIN client_invitations i ON i.id=m.invitation_id AND i.card_id=c.id
      WHERE c.id=$1 AND c.owner_psychologist_id=$2 AND i.consumed_at IS NOT NULL AND i.revoked_at IS NULL
      ${lock?'FOR UPDATE OF c':''}`,[cardId,owner])).rows[0]
    if(!row)throw new AssignmentError('NOT_FOUND')
    return row
  }
  async function verifyClient(token:unknown,expected:string|undefined,membershipId:string){
    const authenticated=await clientIdentityRepository(db).authorizeAssignmentAccess(token,expected)
    if('failure' in authenticated)throw new AssignmentError(authenticated.failure==='UNAUTHENTICATED'?'UNAUTHENTICATED':'SESSION_CHANGED')
    const found=(await db.query<{card_id:string}>(`SELECT m.card_id FROM client_memberships m
      JOIN client_invitations i ON i.id=m.invitation_id AND i.card_id=m.card_id
      WHERE m.id=$1 AND m.client_id=$2 AND i.consumed_at IS NOT NULL AND i.revoked_at IS NULL`,[membershipId,authenticated.id])).rows[0]
    if(!found)throw new AssignmentError('NOT_FOUND')
    return found.card_id
  }
  async function pageOf<T>(clause:string,params:string[],page:AssignmentPage,dto:(row:Row)=>T){
    const limitPos=params.length+1,offsetPos=params.length+2
    const result=(await db.query<{total:number;items:Row[]}>(`
      WITH visible AS MATERIALIZED (${projection} ${clause}),
      page_rows AS (SELECT * FROM visible ORDER BY "createdAt" DESC,id DESC LIMIT $${limitPos} OFFSET $${offsetPos})
      SELECT (SELECT count(*)::int FROM visible) AS total,
       COALESCE(jsonb_agg(to_jsonb(page_rows) ORDER BY "createdAt" DESC,id DESC),'[]'::jsonb) AS items FROM page_rows
    `,[...params,page.limit,(page.page-1)*page.limit])).rows[0]!
    return {items:result.items.map(dto),page:page.page,limit:page.limit,total:result.total}
  }
  return {
    async create(owner:string,cardId:string,input:AssignmentInput){
      const card=await verifyOwner(owner,cardId,true)
      // Card lock serializes request-key replay checks and inserts.
      const existing=(await db.query<Row>(projection+' WHERE a.card_id=$1 AND a.owner_psychologist_id=$2 AND a.client_request_id=$3',[cardId,owner,input.clientRequestId])).rows[0]
      if(existing){
        if(!matches(existing,input))throw new AssignmentError('ASSIGNMENT_CONFLICT')
        return {created:false,assignment:psychDto(existing)}
      }
      const {schedule:s,source:src}=input
      if(!(await db.query('SELECT 1 FROM pg_timezone_names WHERE name=$1',[s.timeZone])).rowCount)throw new AssignmentError('VALIDATION_ERROR')
      if(src.kind==='BUILT_IN'){
        const accessible=await db.query(`SELECT 1 FROM test_template_versions v JOIN test_templates t ON t.id=v.template_id
          WHERE v.id=$1 AND (t.scope='GLOBAL' OR (t.scope='PERSONAL' AND t.owner_psychologist_id=$2))`,[src.versionId,owner])
        if(!accessible.rowCount)throw new AssignmentError('NOT_FOUND')
      }else if(!externalHttpsUrl(src.url))throw new AssignmentError('VALIDATION_ERROR')
      const id=randomUUID()
      await db.query(`INSERT INTO client_test_assignments(id,card_id,owner_psychologist_id,client_request_id,protocol_version_id,stage_id,kind,
        test_version_id,result_visibility,external_title,external_url,external_source_note,first_date,time_zone,early_opening_days)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::date,$14,$15)`,[
        id,cardId,owner,input.clientRequestId,card.protocol_version_id,card.stage_id,src.kind,
        src.kind==='BUILT_IN'?src.versionId:null,src.kind==='BUILT_IN'?src.resultVisibility:null,
        src.kind==='EXTERNAL'?src.title:null,src.kind==='EXTERNAL'?src.url:null,src.kind==='EXTERNAL'?src.sourceNote:null,
        s.firstDate,s.timeZone,s.earlyOpeningDays])
      const row=(await db.query<Row>(projection+' WHERE a.id=$1 AND a.card_id=$2 AND a.owner_psychologist_id=$3',[id,cardId,owner])).rows[0]!
      return {created:true,assignment:psychDto(row)}
    },
    async listPsych(owner:string,cardId:string,page:AssignmentPage){
      await verifyOwner(owner,cardId)
      return pageOf('WHERE a.card_id=$1 AND a.owner_psychologist_id=$2',[cardId,owner],page,psychDto)
    },
    async listClient(token:unknown,expected:string|undefined,membershipId:string,page:AssignmentPage){
      const cardId=await verifyClient(token,expected,membershipId)
      return pageOf('WHERE a.card_id=$1',[cardId],page,clientDto)
    },
    async getClient(token:unknown,expected:string|undefined,membershipId:string,assignmentId:string){
      const cardId=await verifyClient(token,expected,membershipId)
      const row=(await db.query<Row>(projection+' WHERE a.card_id=$1 AND a.id=$2',[cardId,assignmentId])).rows[0]
      if(!row)throw new AssignmentError('NOT_FOUND')
      if(row.availability==='NOT_YET_OPEN')throw new AssignmentError('ASSIGNMENT_NOT_OPEN')
      if(row.kind==='EXTERNAL'){
        const url=row.externalUrl===null?null:externalHttpsUrl(row.externalUrl)
        if(!url)throw new AssignmentError('NOT_FOUND')
        return {...clientDto(row),content:{kind:'EXTERNAL' as const,title:row.externalTitle!,url}}
      }
      const version=(await db.query('SELECT title,author,instructions,questions FROM test_template_versions WHERE id=$1',[row.versionId])).rows[0]
      const parsed=draftContentSchema.safeParse(version)
      const content=parsed.success?publicationContent(parsed.data):null
      // A malformed privileged SQL import must never leak extra question keys.
      if(!content)throw new AssignmentError('NOT_FOUND')
      return {...clientDto(row),content:{kind:'BUILT_IN' as const,title:content.title,instructions:content.instructions,questions:content.questions}}
    },
  }
}
export type AssignmentRepository=ReturnType<typeof assignmentRepository>
export async function withAssignmentTransaction<T>(pool:Pool,work:(repo:AssignmentRepository)=>Promise<T>):Promise<T>{
  const db=await pool.connect();let discard=false
  try{
    await db.query('BEGIN ISOLATION LEVEL READ COMMITTED')
    await db.query("SET LOCAL lock_timeout='5s'")
    await db.query("SET LOCAL statement_timeout='10s'")
    const result=await work(assignmentRepository(db))
    if((await db.query('COMMIT')).command!=='COMMIT')throw new Error('Assignment transaction did not commit')
    return result
  }catch(error){try{await db.query('ROLLBACK')}catch{discard=true};throw error}
  finally{db.release(discard)}
}