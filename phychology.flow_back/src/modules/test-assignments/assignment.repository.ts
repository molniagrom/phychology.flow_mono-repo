import {blockedUrlProjection} from '../external-test-catalog/url-block.js'
import type {Pool,PoolClient} from 'pg'
import type {AssignmentInput,AssignmentPage,OccurrenceDecisionInput} from './assignment.schemas.js'
import type {DecisionRow} from '../therapy-domain/series-state.js'
import type {SeriesRowFields} from '../therapy-domain/series-row.js'
import {seriesColumns} from './occurrence.repository.js'

export type Availability='NOT_YET_OPEN'|'AVAILABLE_EARLY'|'AVAILABLE'
export type AssignmentRow=SeriesRowFields&{
 id:string;cardId:string;protocolVersionId:string;stageId:string;createdAt:Date|string;
 firstDate:string;timeZone:string;earlyOpeningDays:number;opensOn:string;availability:Availability;
 kind:'BUILT_IN'|'EXTERNAL';versionId:string|null;versionNumber:number|null;versionTitle:string|null;
 resultVisibility:'FULL'|'AFTER_REVIEW'|'SCORES_ONLY'|null;externalTitle:string|null;externalUrl:string|null;externalSourceNote:string|null;externalMethodVersionId:string|null;externalCompleted:boolean;externalCatalogVersionId?:string|null;externalBlocked?:boolean;
}
export type LinkedCardRow={protocol_version_id:string;stage_id:string}
const projection=`
  SELECT a.id,a.card_id AS "cardId",a.protocol_version_id AS "protocolVersionId",a.stage_id AS "stageId",a.created_at AS "createdAt",
    to_char(a.first_date,'YYYY-MM-DD') AS "firstDate",a.time_zone AS "timeZone",a.early_opening_days AS "earlyOpeningDays",
    to_char(a.opens_on,'YYYY-MM-DD') AS "opensOn",
    CASE WHEN (statement_timestamp() AT TIME ZONE a.time_zone)::date<a.opens_on THEN 'NOT_YET_OPEN'
         WHEN (statement_timestamp() AT TIME ZONE a.time_zone)::date<a.first_date THEN 'AVAILABLE_EARLY' ELSE 'AVAILABLE' END AS availability,
    a.kind,a.test_version_id AS "versionId",v.version_number AS "versionNumber",v.title AS "versionTitle",
    a.result_visibility AS "resultVisibility",a.external_title AS "externalTitle",a.external_url AS "externalUrl",a.external_source_note AS "externalSourceNote",a.external_method_version_id AS "externalMethodVersionId",a.external_catalog_version_id AS "externalCatalogVersionId",${blockedUrlProjection('a.external_url')} AS "externalBlocked",
    EXISTS(SELECT 1 FROM client_external_results r WHERE r.assignment_id=a.id) AS "externalCompleted", ${seriesColumns}
  FROM client_test_assignments a LEFT JOIN test_template_versions v ON v.id=a.test_version_id
`
type DecisionPersistenceRow=DecisionRow&{occurrenceId:string}
type DecisionInsert={id:string;assignmentId:string;occurrenceId:string;owner:string;input:OccurrenceDecisionInput;
  previousPlannedDate:string;previousOpensOn:string;plannedDate:string|null;opensOn:string|null;boundaryOccurrenceId:string|null;deadlineDate:string|null}
const decisionColumns=`id,occurrence_id AS "occurrenceId",revision,kind,
  to_char(previous_planned_date,'YYYY-MM-DD') AS "previousPlannedDate",to_char(previous_opens_on,'YYYY-MM-DD') AS "previousOpensOn",
  to_char(planned_date,'YYYY-MM-DD') AS "plannedDate",to_char(opens_on,'YYYY-MM-DD') AS "opensOn",created_at::text AS "createdAt",
  to_char(deadline_date,'YYYY-MM-DD') AS "deadlineDate",boundary_occurrence_id AS "boundaryOccurrenceId"`
const membershipScope=`EXISTS (SELECT 1 FROM client_memberships m JOIN client_invitations i ON i.id=m.invitation_id AND i.card_id=m.card_id
  WHERE m.id=$2 AND m.client_id=$3 AND m.card_id=a.card_id AND i.consumed_at IS NOT NULL AND i.revoked_at IS NULL)`
/** Parameterized SQL only. Caller owns one READ COMMITTED transaction. Shared DB role is not RLS. */
export function assignmentQueries(db:PoolClient){
  async function pageOf(clause:string,params:string[],page:AssignmentPage){
    const limitPos=params.length+1,offsetPos=params.length+2
    const result=(await db.query<{total:number;items:AssignmentRow[]}>(`
      WITH visible AS MATERIALIZED (${projection} ${clause}),
      page_rows AS (SELECT * FROM visible ORDER BY "createdAt" DESC,id DESC LIMIT $${limitPos} OFFSET $${offsetPos})
      SELECT (SELECT count(*)::int FROM visible) AS total,
       COALESCE(jsonb_agg(to_jsonb(page_rows) ORDER BY "createdAt" DESC,id DESC),'[]'::jsonb) AS items FROM page_rows
    `,[...params,page.limit,(page.page-1)*page.limit])).rows[0]!
    return {items:result.items,page:page.page,limit:page.limit,total:result.total}
  }
  return {
    async findOwnedLinkedCard(owner:string,cardId:string,lock=false){
      return (await db.query<LinkedCardRow>(`
        SELECT c.protocol_version_id,c.stage_id FROM client_cards c
        JOIN client_memberships m ON m.card_id=c.id JOIN client_invitations i ON i.id=m.invitation_id AND i.card_id=c.id
        WHERE c.id=$1 AND c.owner_psychologist_id=$2 AND i.consumed_at IS NOT NULL AND i.revoked_at IS NULL
        ${lock?'FOR UPDATE OF c':''}`,[cardId,owner])).rows[0]
    },
    async findClientMembership(clientId:string,membershipId:string){
      return (await db.query<{card_id:string}>(`SELECT m.card_id FROM client_memberships m
        JOIN client_invitations i ON i.id=m.invitation_id AND i.card_id=m.card_id
        WHERE m.id=$1 AND m.client_id=$2 AND i.consumed_at IS NOT NULL AND i.revoked_at IS NULL`,[membershipId,clientId])).rows[0]
    },
    async findByRequest(owner:string,cardId:string,requestId:string){
      return (await db.query<AssignmentRow>(projection+' WHERE a.card_id=$1 AND a.owner_psychologist_id=$2 AND a.client_request_id=$3',[cardId,owner,requestId])).rows[0]
    },
    async hasTimeZone(zone:string){
      return Boolean((await db.query('SELECT 1 FROM pg_timezone_names WHERE name=$1',[zone])).rowCount)
    },
    async accessibleVersionKind(owner:string,versionId:string){
      return (await db.query<{kind:'SCORED'|'UNSCORED'}>(`SELECT v.kind FROM test_template_versions v JOIN test_templates t ON t.id=v.template_id
        WHERE v.id=$1 AND (t.scope='GLOBAL' OR (t.scope='PERSONAL' AND t.owner_psychologist_id=$2))`,[versionId,owner])).rows[0]?.kind
    },
    async accessibleExternalMethod(owner:string,versionId:string){
      return Boolean((await db.query('SELECT 1 FROM external_method_versions v JOIN external_methods m ON m.id=v.method_id WHERE v.id=$1 AND m.owner_psychologist_id=$2',[versionId,owner])).rowCount)
    },
    async insert(id:string,owner:string,cardId:string,card:LinkedCardRow,input:AssignmentInput,catalogVersionId:string|null=null){
      const {schedule:s,source:src}=input
      await db.query(`INSERT INTO client_test_assignments(id,card_id,owner_psychologist_id,client_request_id,protocol_version_id,stage_id,kind,
        test_version_id,result_visibility,external_title,external_url,external_source_note,first_date,time_zone,early_opening_days,schedule_mode,total_slots,interval_days,missed_policy,external_method_version_id,external_catalog_version_id)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::date,$14,$15,$16,$17,$18,$19,$20,$21)`,[
        id,cardId,owner,input.clientRequestId,card.protocol_version_id,card.stage_id,src.kind,
        src.kind==='BUILT_IN'?src.versionId:null,src.kind==='BUILT_IN'?src.resultVisibility:null,
        src.kind==='EXTERNAL'?src.title:null,src.kind==='EXTERNAL'?src.url:null,src.kind==='EXTERNAL'?src.sourceNote:null,
        s.firstDate,s.timeZone,s.earlyOpeningDays,s.mode,s.total,s.mode==='single'?null:s.intervalDays,s.mode==='calendar'?s.missedPolicy:null,src.kind==='EXTERNAL'?src.methodVersionId??null:null,catalogVersionId])
      return (await db.query<AssignmentRow>(projection+' WHERE a.id=$1 AND a.card_id=$2 AND a.owner_psychologist_id=$3',[id,cardId,owner])).rows[0]
    },
    listOwned(owner:string,cardId:string,page:AssignmentPage){
      return pageOf('WHERE a.card_id=$1 AND a.owner_psychologist_id=$2',[cardId,owner],page)
    },
    listMembership(cardId:string,membershipId:string,clientId:string,page:AssignmentPage){
      return pageOf('WHERE a.card_id=$1 AND '+membershipScope,[cardId,membershipId,clientId],page)
    },
    async lockOwnedAssignment(owner:string,cardId:string,assignmentId:string){
      return Boolean((await db.query(`SELECT a.id FROM client_test_assignments a
        JOIN client_memberships m ON m.card_id=a.card_id JOIN client_invitations i ON i.id=m.invitation_id AND i.card_id=m.card_id
        WHERE a.id=$1 AND a.card_id=$2 AND a.owner_psychologist_id=$3 AND i.consumed_at IS NOT NULL AND i.revoked_at IS NULL
        FOR UPDATE OF a`,[assignmentId,cardId,owner])).rowCount)
    },
    async findDecisionByRequest(assignmentId:string,owner:string,requestId:string){
      return (await db.query<DecisionPersistenceRow>('SELECT '+decisionColumns+' FROM client_test_occurrence_decisions WHERE assignment_id=$1 AND owner_psychologist_id=$2 AND client_request_id=$3',[assignmentId,owner,requestId])).rows[0]
    },
    async insertDecision(value:DecisionInsert){
      return (await db.query<DecisionPersistenceRow>(`INSERT INTO client_test_occurrence_decisions
        (id,assignment_id,occurrence_id,owner_psychologist_id,client_request_id,revision,kind,previous_planned_date,previous_opens_on,planned_date,opens_on,boundary_occurrence_id,deadline_date)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8::date,$9::date,$10::date,$11::date,$12,$13::date) RETURNING ${decisionColumns}`,
        [value.id,value.assignmentId,value.occurrenceId,value.owner,value.input.clientRequestId,value.input.expectedRevision+1,value.input.kind,
          value.previousPlannedDate,value.previousOpensOn,value.plannedDate,value.opensOn,value.boundaryOccurrenceId,value.deadlineDate])).rows[0]
    },
    async findOwnedAssignment(owner:string,cardId:string,assignmentId:string){
      return (await db.query<AssignmentRow>(projection+' WHERE a.card_id=$1 AND a.owner_psychologist_id=$2 AND a.id=$3',[cardId,owner,assignmentId])).rows[0]
    },
    async findMembershipAssignment(cardId:string,membershipId:string,clientId:string,assignmentId:string){
      return (await db.query<AssignmentRow>(projection+' WHERE a.card_id=$1 AND '+membershipScope+' AND a.id=$4',[cardId,membershipId,clientId,assignmentId])).rows[0]
    },
    async findPublishedContent(versionId:string){
      return (await db.query('SELECT title,author,instructions,questions FROM test_template_versions WHERE id=$1',[versionId])).rows[0]
    },
  }
}
/** One checked transaction/client; use case runs entirely within its lock lifetime. */
export async function runAssignmentTransaction<T>(pool:Pool,work:(db:PoolClient)=>Promise<T>):Promise<T>{
  const db=await pool.connect();let discard=false
  try{
    await db.query('BEGIN ISOLATION LEVEL READ COMMITTED')
    await db.query("SET LOCAL lock_timeout='5s'")
    await db.query("SET LOCAL statement_timeout='10s'")
    const result=await work(db)
    if((await db.query('COMMIT')).command!=='COMMIT')throw new Error('Assignment transaction did not commit')
    return result
  }catch(error){try{await db.query('ROLLBACK')}catch{discard=true};throw error}
  finally{db.release(discard)}
}
