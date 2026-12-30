import type {PoolClient} from 'pg'
import type {AssignmentPage} from '../test-assignments/assignment.schemas.js'
import type {SeriesRowFields} from '../therapy-domain/series-row.js'
import {seriesColumns} from '../test-assignments/occurrence.repository.js'
export type DashboardMetrics={linkedClients:number;assignments:number;completedPassages:number;activeInvitations:number}
export type DashboardClient={cardId:string;number:number;pseudonym:string;protocolTitle:string;stageTitle:string}
export type DashboardAssignmentRow=SeriesRowFields&{assignmentId:string;cardId:string;pseudonym:string;title:string;kind:'BUILT_IN'|'EXTERNAL';firstDate:string;timeZone:string;earlyOpeningDays:number;externalMethodVersionId:string|null;externalCompleted:boolean}
export type DashboardAnalytics={metrics:DashboardMetrics;assignmentProgress:{noRecordedCompletion:number;partiallyCompleted:number;fullyCompleted:number;linkOnly:number};
  passages:{builtIn:number;external:number};history:{manualBuiltIn:number;manualExternal:number;importedBuiltIn:number;importedExternal:number}}
const ownedAssignmentsCte=`        WITH owned AS MATERIALIZED (
          SELECT c.id,c.number,c.created_at,c.protocol_version_id,c.stage_id,
            m.id AS membership_id,m.pseudonym,
            (m.id IS NOT NULL AND linked.consumed_at IS NOT NULL AND linked.revoked_at IS NULL) AS linked,
            (m.id IS NULL AND latest.consumed_at IS NULL AND latest.revoked_at IS NULL AND latest.expires_at>statement_timestamp()
             AND latest.failed_code_attempts<5 AND latest.id IS NOT NULL) AS active_invitation
          FROM client_cards c
          LEFT JOIN client_memberships m ON m.card_id=c.id
          LEFT JOIN client_invitations linked ON linked.id=m.invitation_id AND linked.card_id=c.id
          LEFT JOIN LATERAL (SELECT i.id,i.consumed_at,i.revoked_at,i.expires_at,i.failed_code_attempts
             FROM client_invitations i WHERE i.card_id=c.id ORDER BY i.generation DESC LIMIT 1) latest ON true
          WHERE c.owner_psychologist_id=$1
        ), assignments AS MATERIALIZED (
          SELECT a.id,a.card_id,a.kind,a.test_version_id,a.external_title,a.external_method_version_id,a.first_date,a.early_opening_days,a.time_zone,
            a.schedule_mode,a.total_slots,a.interval_days,a.missed_policy,a.created_at,c.membership_id,c.pseudonym FROM owned c JOIN client_test_assignments a ON a.card_id=c.id
          WHERE c.linked AND a.owner_psychologist_id=$1
        )`
const assignmentProjection=`          SELECT a.id AS "assignmentId",a.card_id AS "cardId",a.pseudonym,a.kind,
            COALESCE(v.title,a.external_title) AS title,
            to_char(a.first_date,'YYYY-MM-DD') AS "firstDate",a.time_zone AS "timeZone",a.early_opening_days AS "earlyOpeningDays",
            a.external_method_version_id AS "externalMethodVersionId",
            EXISTS(SELECT 1 FROM client_external_results r WHERE r.assignment_id=a.id AND r.membership_id=a.membership_id AND r.method_version_id=a.external_method_version_id) AS "externalCompleted",
            a.created_at, ${seriesColumns}
`
export function dashboardQueries(db:PoolClient){
  return {
    async summary(owner:string){
      // Scope is established once; metrics and previews are a single PostgreSQL statement snapshot.
      // Only the bounded recent assignment set expands the existing series projection.
      const result=await db.query<{metrics:DashboardMetrics;clients:DashboardClient[];recentAssignments:DashboardAssignmentRow[]}>(`
        ${ownedAssignmentsCte}, latest_clients AS (
          SELECT c.id AS "cardId",c.number,c.pseudonym,p.title AS "protocolTitle",s.title AS "stageTitle",c.created_at
          FROM owned c JOIN protocol_versions p ON p.id=c.protocol_version_id
          JOIN protocol_stages s ON s.version_id=p.id AND s.id=c.stage_id
          WHERE c.linked ORDER BY c.created_at DESC,c.id DESC LIMIT 4
        ), latest_assignments AS (
          ${assignmentProjection}
          FROM (SELECT * FROM assignments ORDER BY created_at DESC,id DESC LIMIT 4) a
          LEFT JOIN test_template_versions v ON v.id=a.test_version_id
        )
        SELECT jsonb_build_object(
          'linkedClients',(SELECT count(*)::int FROM owned WHERE linked),
          'assignments',(SELECT count(*)::int FROM assignments),
          'activeInvitations',(SELECT count(*)::int FROM owned WHERE active_invitation),
          'completedPassages',(
            (SELECT count(*)::int FROM assignments a JOIN client_test_attempts t ON t.assignment_id=a.id AND t.membership_id=a.membership_id AND t.test_version_id=a.test_version_id
              WHERE a.kind='BUILT_IN' AND t.status='SUBMITTED')
            +(SELECT count(*)::int FROM assignments a JOIN client_external_results r ON r.assignment_id=a.id AND r.membership_id=a.membership_id AND r.method_version_id=a.external_method_version_id WHERE a.kind='EXTERNAL')
          )
        ) metrics,
        COALESCE((SELECT jsonb_agg(to_jsonb(c)-'created_at' ORDER BY c.created_at DESC,c."cardId" DESC) FROM latest_clients c),'[]'::jsonb) clients,
        COALESCE((SELECT jsonb_agg(to_jsonb(a)-'created_at' ORDER BY a.created_at DESC,a."assignmentId" DESC) FROM latest_assignments a),'[]'::jsonb) "recentAssignments"
      `,[owner])
      return result.rows[0]!
    },
    async assignments(owner:string,page:AssignmentPage){
      const result=await db.query<{total:number;items:DashboardAssignmentRow[]}>(`
        ${ownedAssignmentsCte}, page_rows AS (
          SELECT * FROM assignments ORDER BY created_at DESC,id DESC LIMIT $2 OFFSET $3
        ), selected AS (
          ${assignmentProjection}
          FROM page_rows a LEFT JOIN test_template_versions v ON v.id=a.test_version_id
        )
        SELECT (SELECT count(*)::int FROM assignments) total,
          COALESCE((SELECT jsonb_agg(to_jsonb(a)-'created_at' ORDER BY a.created_at DESC,a."assignmentId" DESC) FROM selected a),'[]'::jsonb) items
      `,[owner,page.limit,(page.page-1)*page.limit])
      return {...result.rows[0]!,page:page.page,limit:page.limit}
    },
    async analytics(owner:string){
      const result=await db.query<DashboardAnalytics>(`
        ${ownedAssignmentsCte}, built_completions AS MATERIALIZED (
          SELECT a.id,count(*)::int completed FROM assignments a
          JOIN client_test_attempts t ON t.assignment_id=a.id AND t.membership_id=a.membership_id AND t.test_version_id=a.test_version_id
          WHERE a.kind='BUILT_IN' AND t.status='SUBMITTED' GROUP BY a.id
        ), external_completions AS MATERIALIZED (
          SELECT a.id,count(*)::int completed FROM assignments a JOIN client_external_results r
            ON r.assignment_id=a.id AND r.membership_id=a.membership_id AND r.method_version_id=a.external_method_version_id
          WHERE a.kind='EXTERNAL' GROUP BY a.id
        ), progress AS MATERIALIZED (
          SELECT a.id,a.total_slots,(a.kind='EXTERNAL' AND a.external_method_version_id IS NULL) link_only,
            COALESCE(b.completed,e.completed,0) completed
          FROM assignments a LEFT JOIN built_completions b ON b.id=a.id LEFT JOIN external_completions e ON e.id=a.id
        ), historical_builtin AS MATERIALIZED (
          SELECT r.id,b.id IS NOT NULL imported FROM owned c
          JOIN client_historical_results r ON r.card_id=c.id AND r.owner_psychologist_id=$1
          LEFT JOIN client_history_import_items i ON i.historical_record_id=r.id
          LEFT JOIN client_history_import_batches b ON b.id=i.batch_id AND b.card_id=c.id AND b.owner_psychologist_id=$1
          WHERE c.linked
        ), historical_external AS MATERIALIZED (
          SELECT r.id,b.id IS NOT NULL imported FROM owned c
          JOIN client_external_historical_results r ON r.card_id=c.id AND r.owner_psychologist_id=$1
          LEFT JOIN client_history_import_items i ON i.external_historical_record_id=r.id
          LEFT JOIN client_history_import_batches b ON b.id=i.batch_id AND b.card_id=c.id AND b.owner_psychologist_id=$1
          WHERE c.linked
        ), passage_totals AS (
          SELECT COALESCE((SELECT sum(completed)::int FROM built_completions),0) builtin,
            COALESCE((SELECT sum(completed)::int FROM external_completions),0) external
        )
        SELECT jsonb_build_object(
          'linkedClients',(SELECT count(*)::int FROM owned WHERE linked),
          'assignments',(SELECT count(*)::int FROM assignments),
          'activeInvitations',(SELECT count(*)::int FROM owned WHERE active_invitation),
          'completedPassages',p.builtin+p.external
        ) metrics,
        jsonb_build_object(
          'noRecordedCompletion',(SELECT count(*)::int FROM progress WHERE NOT link_only AND completed=0),
          'partiallyCompleted',(SELECT count(*)::int FROM progress WHERE NOT link_only AND completed>0 AND completed<total_slots),
          'fullyCompleted',(SELECT count(*)::int FROM progress WHERE NOT link_only AND completed=total_slots),
          'linkOnly',(SELECT count(*)::int FROM progress WHERE link_only)
        ) "assignmentProgress",
        jsonb_build_object('builtIn',p.builtin,'external',p.external) passages,
        jsonb_build_object(
          'manualBuiltIn',(SELECT count(*)::int FROM historical_builtin WHERE NOT imported),
          'manualExternal',(SELECT count(*)::int FROM historical_external WHERE NOT imported),
          'importedBuiltIn',(SELECT count(*)::int FROM historical_builtin WHERE imported),
          'importedExternal',(SELECT count(*)::int FROM historical_external WHERE imported)
        ) history
        FROM passage_totals p
      `,[owner])
      return result.rows[0]!
    }
  }
}
