import type {PoolClient} from 'pg'
import type {AssignmentPage} from '../test-assignments/assignment.schemas.js'
type Scope={owner:string;cardId:string}|{clientId:string;membershipId:string}
type HistoryRow={
  source:'BUILT_IN'|'MANUAL_HISTORY'|'EXTERNAL_ASSIGNMENT'|'EXTERNAL_HISTORY';recordId:string;attemptId:string|null;assignmentId:string|null;occurrenceId:string|null;slotNo:number|null;mode:'single'|'calendar'|'afterCompletion'|null;
  date:string;submittedAt:string|null;enteredAt:string|null;eventAt:string;protocol:{versionId:string;title:string};stage:{id:string;title:string};
  test:{versionId:string;templateId:string;versionNumber:number;title:string};
  kind:'UNSCORED'|'SCORED';visibility:'FULL'|'SCORES_ONLY'|'AFTER_REVIEW'|'OWNER_ONLY'|'CLIENT_VISIBLE';released:boolean;snapshot:unknown;externalFields:unknown;authorRole:'CLIENT'|'PSYCHOLOGIST'|null;revision:number|null;entrySource:'MANUAL'|'EXCEL_IMPORT'|null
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
          SELECT 'BUILT_IN'::text AS source,t.id AS "recordId",t.id AS "attemptId",a.id AS "assignmentId",o.id AS "occurrenceId",t.slot_no AS "slotNo",
            a.schedule_mode AS mode,to_char((t.submitted_at AT TIME ZONE a.time_zone)::date,'YYYY-MM-DD') AS date,
            t.submitted_at AS "submittedAt",NULL::timestamptz AS "enteredAt",t.submitted_at AS "eventAt",
            jsonb_build_object('versionId',p.id,'title',p.title) AS protocol,
            jsonb_build_object('id',s.id,'title',s.title) AS stage,
            jsonb_build_object('versionId',v.id,'templateId',v.template_id,'versionNumber',v.version_number,'title',v.title) AS test,
            v.kind,a.result_visibility AS visibility,l.attempt_id IS NOT NULL AS released,r.snapshot,NULL::jsonb AS "externalFields",NULL::text AS "authorRole",NULL::integer AS revision,NULL::text AS "entrySource"
          FROM scope x JOIN client_test_assignments a ON a.card_id=x.card_id AND a.owner_psychologist_id=x.owner_psychologist_id
          JOIN client_test_attempts t ON t.assignment_id=a.id AND t.membership_id=x.membership_id AND t.status='SUBMITTED'
            AND t.test_version_id=a.test_version_id AND t.protocol_version_id=a.protocol_version_id AND t.stage_id=a.stage_id
          JOIN client_test_occurrences o ON o.assignment_id=t.assignment_id AND o.slot_no=t.slot_no
          JOIN test_template_versions v ON v.id=t.test_version_id
          LEFT JOIN client_test_attempt_completion_context cc ON cc.attempt_id=t.id AND cc.card_id=a.card_id
          JOIN protocol_versions p ON p.id=COALESCE(cc.protocol_version_id,t.protocol_version_id) AND p.published_at IS NOT NULL
          JOIN protocol_stages s ON s.version_id=p.id AND s.id=COALESCE(cc.stage_id,t.stage_id)
          LEFT JOIN client_test_results r ON r.attempt_id=t.id AND r.assignment_id=a.id AND r.occurrence_id=o.id
            AND r.slot_no=t.slot_no AND r.test_version_id=v.id AND r.submitted_at=t.submitted_at
          LEFT JOIN client_test_result_releases l ON l.attempt_id=r.attempt_id AND l.owner_psychologist_id=a.owner_psychologist_id
          WHERE a.kind='BUILT_IN' AND t.submitted_at IS NOT NULL
            AND ((v.kind='UNSCORED' AND r.attempt_id IS NULL AND a.result_visibility IN('FULL','AFTER_REVIEW'))
              OR (v.kind='SCORED' AND r.attempt_id IS NOT NULL AND a.result_visibility IN('SCORES_ONLY','AFTER_REVIEW')
                ${isClient?"AND (a.result_visibility='SCORES_ONLY' OR l.attempt_id IS NOT NULL)":''}))
          UNION ALL
          SELECT 'MANUAL_HISTORY'::text,h.id,NULL::uuid,NULL::uuid,NULL::uuid,NULL::integer,NULL::text,
            to_char(h.actual_date,'YYYY-MM-DD'),NULL::timestamptz,h.entered_at,h.entered_at,
            jsonb_build_object('versionId',p.id,'title',p.title),jsonb_build_object('id',s.id,'title',s.title),
            jsonb_build_object('versionId',v.id,'templateId',v.template_id,'versionNumber',v.version_number,'title',v.title),
            v.kind,h.visibility,l.record_id IS NOT NULL,h.snapshot,NULL::jsonb,NULL::text,NULL::integer,CASE WHEN b.id IS NOT NULL THEN 'EXCEL_IMPORT' ELSE 'MANUAL' END
          FROM scope x JOIN client_historical_results h ON h.card_id=x.card_id AND h.owner_psychologist_id=x.owner_psychologist_id
          JOIN test_template_versions v ON v.id=h.test_version_id AND v.kind='SCORED'
          JOIN protocol_versions p ON p.id=h.protocol_version_id AND p.published_at IS NOT NULL
          JOIN protocol_stages s ON s.version_id=p.id AND s.id=h.stage_id
          LEFT JOIN client_historical_result_releases l ON l.record_id=h.id AND l.owner_psychologist_id=h.owner_psychologist_id
          LEFT JOIN client_history_import_items j ON j.historical_record_id=h.id LEFT JOIN client_history_import_batches b ON b.id=j.batch_id AND b.card_id=h.card_id AND b.owner_psychologist_id=h.owner_psychologist_id
          WHERE h.visibility IN('OWNER_ONLY','CLIENT_VISIBLE') ${isClient?"AND (h.visibility='CLIENT_VISIBLE' OR l.record_id IS NOT NULL)":''}
          UNION ALL
          SELECT 'EXTERNAL_ASSIGNMENT'::text,r.id,NULL::uuid,a.id,o.id,r.slot_no,a.schedule_mode,
            to_char(r.actual_date,'YYYY-MM-DD'),NULL::timestamptz,r.entered_at,r.entered_at,
            jsonb_build_object('versionId',p.id,'title',p.title),jsonb_build_object('id',s.id,'title',s.title),
            jsonb_build_object('versionId',v.id,'templateId',v.method_id,'versionNumber',v.version_number,'title',v.title),
            'SCORED'::text,'CLIENT_VISIBLE'::text,false,COALESCE(k.values_snapshot,r.values_snapshot),v.fields,r.author_role,COALESCE(k.revision,1),NULL::text
          FROM scope x JOIN client_test_assignments a ON a.card_id=x.card_id AND a.owner_psychologist_id=x.owner_psychologist_id
          JOIN client_external_results r ON r.assignment_id=a.id AND r.membership_id=x.membership_id AND r.method_version_id=a.external_method_version_id
          JOIN client_test_occurrences o ON o.id=r.occurrence_id AND o.assignment_id=a.id AND o.slot_no=r.slot_no
          JOIN external_method_versions v ON v.id=r.method_version_id JOIN external_methods e ON e.id=v.method_id AND e.owner_psychologist_id=x.owner_psychologist_id
          JOIN protocol_versions p ON p.id=r.protocol_version_id AND p.published_at IS NOT NULL
          JOIN protocol_stages s ON s.version_id=p.id AND s.id=r.stage_id
          LEFT JOIN LATERAL (SELECT revision,values_snapshot FROM client_external_result_corrections WHERE record_id=r.id ORDER BY revision DESC LIMIT 1) k ON true
          WHERE a.kind='EXTERNAL' AND a.schedule_mode='single'
          UNION ALL
          SELECT 'EXTERNAL_HISTORY'::text,h.id,NULL::uuid,NULL::uuid,NULL::uuid,NULL::integer,NULL::text,
            to_char(h.actual_date,'YYYY-MM-DD'),NULL::timestamptz,h.entered_at,h.entered_at,
            jsonb_build_object('versionId',p.id,'title',p.title),jsonb_build_object('id',s.id,'title',s.title),
            jsonb_build_object('versionId',v.id,'templateId',v.method_id,'versionNumber',v.version_number,'title',v.title),
            'SCORED'::text,h.visibility,l.record_id IS NOT NULL,h.values_snapshot,v.fields,'PSYCHOLOGIST'::text,NULL::integer,CASE WHEN b.id IS NOT NULL THEN 'EXCEL_IMPORT' ELSE 'MANUAL' END
          FROM scope x JOIN client_external_historical_results h ON h.card_id=x.card_id AND h.owner_psychologist_id=x.owner_psychologist_id
          JOIN external_method_versions v ON v.id=h.method_version_id JOIN external_methods e ON e.id=v.method_id AND e.owner_psychologist_id=x.owner_psychologist_id
          JOIN protocol_versions p ON p.id=h.protocol_version_id AND p.published_at IS NOT NULL
          JOIN protocol_stages s ON s.version_id=p.id AND s.id=h.stage_id
          LEFT JOIN client_external_historical_result_releases l ON l.record_id=h.id AND l.owner_psychologist_id=h.owner_psychologist_id
          LEFT JOIN client_history_import_items j ON j.external_historical_record_id=h.id LEFT JOIN client_history_import_batches b ON b.id=j.batch_id AND b.card_id=h.card_id AND b.owner_psychologist_id=h.owner_psychologist_id
          WHERE h.visibility IN('OWNER_ONLY','CLIENT_VISIBLE') ${isClient?"AND (h.visibility='CLIENT_VISIBLE' OR l.record_id IS NOT NULL)":''}
        )`
  return {sql,params}
}
export type TrendSelection={versionId:string;scaleId:string;limit:number;methodKind:'BUILT_IN'|'EXTERNAL'}
export function historyQueries(db:PoolClient){
  return {
    async page(scope:Scope,page:AssignmentPage){
      const {sql,params}=visibleCte(scope)
      const {rows}=await db.query<{allowed:boolean;total:number;items:HistoryRow[]}>(`${sql}, selected AS (
          SELECT * FROM visible ORDER BY date DESC,"eventAt" DESC,"recordId" DESC,source DESC LIMIT $3 OFFSET $4
        )
        SELECT EXISTS(SELECT 1 FROM scope) allowed,(SELECT count(*)::int FROM visible) total,
          COALESCE((SELECT jsonb_agg(to_jsonb(selected) ORDER BY date DESC,"eventAt" DESC,"recordId" DESC,source DESC) FROM selected),'[]'::jsonb) items
      `,[...params,page.limit,(page.page-1)*page.limit])
      return rows[0]!
    },
    async trend(scope:Scope,selection:TrendSelection){
      const {sql,params}=visibleCte(scope)
      // EXISTS keeps each submitted attempt exactly once. Count and cap are applied
      // only after the shared visibility boundary and exact immutable version/scale.
      const {rows}=await db.query<{allowed:boolean;total:number;items:Pick<HistoryRow,'source'|'recordId'|'attemptId'|'date'|'submittedAt'|'enteredAt'|'eventAt'|'test'|'snapshot'|'externalFields'>[]}>(`${sql}, matching AS MATERIALIZED (
        SELECT source,"recordId","attemptId",date,"submittedAt","enteredAt","eventAt",test,snapshot,"externalFields" FROM visible
        WHERE kind='SCORED' AND test->>'versionId'=$3 AND ((source IN('EXTERNAL_ASSIGNMENT','EXTERNAL_HISTORY'))=($6::text='EXTERNAL')) AND EXISTS (
          SELECT 1 FROM jsonb_array_elements(CASE WHEN source IN('EXTERNAL_ASSIGNMENT','EXTERNAL_HISTORY') THEN snapshot ELSE snapshot->'scales' END) AS entry
          WHERE CASE WHEN source IN('EXTERNAL_ASSIGNMENT','EXTERNAL_HISTORY') THEN entry->>'fieldId' ELSE entry->>'scaleId' END=$4
        )
      ), selected AS (
        SELECT * FROM matching ORDER BY date DESC,"eventAt" DESC,"recordId" DESC,source DESC LIMIT $5
      )
      SELECT EXISTS(SELECT 1 FROM scope) allowed,(SELECT count(*)::int FROM matching) total,
        COALESCE((SELECT jsonb_agg(to_jsonb(selected) ORDER BY date ASC,"eventAt" ASC,"recordId" ASC,source ASC) FROM selected),'[]'::jsonb) items`,
        [...params,selection.versionId,selection.scaleId,selection.limit,selection.methodKind])
      return rows[0]!
    },
  }
}