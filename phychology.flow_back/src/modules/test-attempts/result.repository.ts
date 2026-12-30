import type {PoolClient} from 'pg'
import type {ResultSnapshot} from './result.schemas.js'

type ResultScope={assignmentId:string;occurrenceId?:string}&(
  {clientId:string;membershipId:string}|{owner:string;cardId:string}
)
type ResultRow={
  attemptId:string
  kind:'UNSCORED'|'SCORED'
  visibility:'FULL'|'AFTER_REVIEW'|'SCORES_ONLY'
  released:boolean
  snapshot:unknown
}

/** Only submitted rows of the selected membership or owned card. No raw
 * answers or scoring keys in a result read, including before release. */
export function resultQueries(db:PoolClient){
  return {
    async pinnedRules(versionId:string){
      return (await db.query<{id:string;kind:'UNSCORED'|'SCORED';plan:unknown}>(
        'SELECT id,kind,scoring_plan AS plan FROM test_template_versions WHERE id=$1',[versionId])).rows[0]
    },
    async insert(attemptId:string,occurrenceId:string,snapshot:ResultSnapshot){
      // Copy the exact PostgreSQL timestamp, including sub-millisecond precision.
      const result=await db.query(`INSERT INTO client_test_results
        (attempt_id,assignment_id,occurrence_id,slot_no,test_version_id,submitted_at,snapshot)
        SELECT id,assignment_id,$2,slot_no,test_version_id,submitted_at,$3::jsonb
        FROM client_test_attempts WHERE id=$1 AND status='SUBMITTED'`,
        [attemptId,occurrenceId,JSON.stringify(snapshot)])
      if(result.rowCount!==1)throw new Error('Result insert unavailable')
    },
    async psychSessionActive(owner:string,tokenHash:string){
      return Boolean((await db.query(`SELECT 1 FROM auth_sessions s JOIN users u ON u.id=s.user_id
        WHERE s.token_hash=$1 AND s.user_id=$2 AND u.role='PSYCHOLOGIST'
          AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp() FOR SHARE OF s,u`,[tokenHash,owner])).rowCount)
    },
    async find(scope:ResultScope){
      const client='clientId' in scope
      const actor=client?[scope.membershipId,scope.clientId]:[scope.cardId,scope.owner]
      return (await db.query<ResultRow>(`SELECT t.id AS "attemptId",v.kind,a.result_visibility AS visibility,
          l.attempt_id IS NOT NULL AS released,
          CASE WHEN $5::boolean OR a.result_visibility='SCORES_ONLY' OR l.attempt_id IS NOT NULL THEN r.snapshot END AS snapshot
        FROM client_test_assignments a
        JOIN client_cards c ON c.id=a.card_id AND c.owner_psychologist_id=a.owner_psychologist_id
        JOIN client_memberships m ON m.card_id=c.id
        JOIN client_invitations i ON i.id=m.invitation_id AND i.card_id=c.id
        JOIN test_template_versions v ON v.id=a.test_version_id
        JOIN client_test_occurrences o ON o.assignment_id=a.id
        JOIN client_test_attempts t ON t.assignment_id=a.id AND t.slot_no=o.slot_no
          AND t.membership_id=m.id AND t.test_version_id=v.id AND t.status='SUBMITTED'
        LEFT JOIN client_test_results r ON r.attempt_id=t.id AND r.occurrence_id=o.id
        LEFT JOIN client_test_result_releases l ON l.attempt_id=r.attempt_id
        WHERE a.id=$1 AND a.kind='BUILT_IN' AND i.consumed_at IS NOT NULL AND i.revoked_at IS NULL
          AND ((a.schedule_mode='single' AND $2::uuid IS NULL AND o.slot_no=1)
            OR (a.schedule_mode<>'single' AND o.id=$2))
          AND ${client?'m.id=$3 AND m.client_id=$4':'a.card_id=$3 AND a.owner_psychologist_id=$4'}`,
        [scope.assignmentId,scope.occurrenceId??null,...actor,!client])).rows[0]
    },
    async release(attemptId:string,owner:string){
      await db.query(`INSERT INTO client_test_result_releases(attempt_id,owner_psychologist_id)
        VALUES($1,$2) ON CONFLICT(attempt_id) DO NOTHING`,[attemptId,owner])
    },
  }
}
