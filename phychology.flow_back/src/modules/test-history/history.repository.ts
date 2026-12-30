import type {PoolClient} from 'pg'
import type {AssignmentPage} from '../test-assignments/assignment.schemas.js'
type Scope={owner:string;cardId:string}|{clientId:string;membershipId:string}
type HistoryRow={
  attemptId:string;assignmentId:string;occurrenceId:string;slotNo:number;mode:'single'|'calendar'|'afterCompletion';
  date:string;submittedAt:string;protocol:{versionId:string;title:string};stage:{id:string;title:string};
  test:{versionId:string;templateId:string;versionNumber:number;title:string};
  kind:'UNSCORED'|'SCORED';visibility:'FULL'|'SCORES_ONLY'|'AFTER_REVIEW';released:boolean;snapshot:unknown
}
/** One visibility predicate for all history and graph reads. */
function visibleCte(scope:Scope){
  const isClient='clientId' in scope
  const params=isClient?[scope.membershipId,scope.clientId]:[scope.cardId,scope.owner]
  const sql=`
        WITH scope AS MATERIALIZED (
          SELECT c.id AS card_id,c.owner_psychologist_id,m.id AS membership_id
          FROM client_cards c JOIN client_memberships m ON m.card_id=c.id
          JOIN client_invitations i ON i.id=m.invitation_id AND i.card_id=c.id
          WHERE ${isClient?'m.id=$1 AND m.client_id=$2':'c.id=$1 AND c.owner_psychologist_id=$2'}
            AND i.consumed_at IS NOT NULL AND i.revoked_at IS NULL
        ), visible AS MATERIALIZED (
          SELECT t.id AS "attemptId",a.id AS "assignmentId",o.id AS "occurrenceId",t.slot_no AS "slotNo",
            a.schedule_mode AS mode,to_char((t.submitted_at AT TIME ZONE a.time_zone)::date,'YYYY-MM-DD') AS date,
            t.submitted_at AS "submittedAt",
            jsonb_build_object('versionId',p.id,'title',p.title) AS protocol,
            jsonb_build_object('id',s.id,'title',s.title) AS stage,
            jsonb_build_object('versionId',v.id,'templateId',v.template_id,'versionNumber',v.version_number,'title',v.title) AS test,
            v.kind,a.result_visibility AS visibility,l.attempt_id IS NOT NULL AS released,r.snapshot
          FROM scope x JOIN client_test_assignments a ON a.card_id=x.card_id AND a.owner_psychologist_id=x.owner_psychologist_id
          JOIN client_test_attempts t ON t.assignment_id=a.id AND t.membership_id=x.membership_id AND t.status='SUBMITTED'
            AND t.test_version_id=a.test_version_id AND t.protocol_version_id=a.protocol_version_id AND t.stage_id=a.stage_id
          JOIN client_test_occurrences o ON o.assignment_id=t.assignment_id AND o.slot_no=t.slot_no
          JOIN test_template_versions v ON v.id=t.test_version_id
          JOIN protocol_versions p ON p.id=t.protocol_version_id AND p.published_at IS NOT NULL
          JOIN protocol_stages s ON s.version_id=p.id AND s.id=t.stage_id
          LEFT JOIN client_test_results r ON r.attempt_id=t.id AND r.assignment_id=a.id AND r.occurrence_id=o.id
            AND r.slot_no=t.slot_no AND r.test_version_id=v.id AND r.submitted_at=t.submitted_at
          LEFT JOIN client_test_result_releases l ON l.attempt_id=r.attempt_id AND l.owner_psychologist_id=a.owner_psychologist_id
          WHERE a.kind='BUILT_IN' AND t.submitted_at IS NOT NULL
            AND ((v.kind='UNSCORED' AND r.attempt_id IS NULL AND a.result_visibility IN('FULL','AFTER_REVIEW'))
              OR (v.kind='SCORED' AND r.attempt_id IS NOT NULL AND a.result_visibility IN('SCORES_ONLY','AFTER_REVIEW')
                ${isClient?"AND (a.result_visibility='SCORES_ONLY' OR l.attempt_id IS NOT NULL)":''}))
        )`
  return {sql,params}
}
export type TrendSelection={versionId:string;scaleId:string;limit:number}
export function historyQueries(db:PoolClient){
  return {
    async page(scope:Scope,page:AssignmentPage){
      const {sql,params}=visibleCte(scope)
      const {rows}=await db.query<{allowed:boolean;total:number;items:HistoryRow[]}>(`${sql}, selected AS (
          SELECT * FROM visible ORDER BY "submittedAt" DESC,"attemptId" DESC LIMIT $3 OFFSET $4
        )
        SELECT EXISTS(SELECT 1 FROM scope) allowed,(SELECT count(*)::int FROM visible) total,
          COALESCE((SELECT jsonb_agg(to_jsonb(selected) ORDER BY "submittedAt" DESC,"attemptId" DESC) FROM selected),'[]'::jsonb) items
      `,[...params,page.limit,(page.page-1)*page.limit])
      return rows[0]!
    },
    async trend(scope:Scope,selection:TrendSelection){
      const {sql,params}=visibleCte(scope)
      // EXISTS keeps each submitted attempt exactly once. Count and cap are applied
      // only after the shared visibility boundary and exact immutable version/scale.
      const {rows}=await db.query<{allowed:boolean;total:number;items:Pick<HistoryRow,'attemptId'|'date'|'submittedAt'|'test'|'snapshot'>[]}>(`${sql}, matching AS MATERIALIZED (
        SELECT "attemptId",date,"submittedAt",test,snapshot FROM visible
        WHERE kind='SCORED' AND test->>'versionId'=$3 AND EXISTS (
          SELECT 1 FROM jsonb_array_elements(snapshot->'scales') AS entry WHERE entry->>'scaleId'=$4
        )
      ), selected AS (
        SELECT * FROM matching ORDER BY date DESC,"submittedAt" DESC,"attemptId" DESC LIMIT $5
      )
      SELECT EXISTS(SELECT 1 FROM scope) allowed,(SELECT count(*)::int FROM matching) total,
        COALESCE((SELECT jsonb_agg(to_jsonb(selected) ORDER BY date ASC,"submittedAt" ASC,"attemptId" ASC) FROM selected),'[]'::jsonb) items`,
        [...params,selection.versionId,selection.scaleId,selection.limit])
      return rows[0]!
    },
  }
}