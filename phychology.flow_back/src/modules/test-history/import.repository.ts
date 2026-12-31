import type {PoolClient} from 'pg'
export type DuplicateKey={source:'BUILT_IN'|'EXTERNAL';versionId:string;protocolVersionId:string;stageId:string;date:string}
export function importQueries(db:PoolClient){
  return {
    async stages(owner:string,versionId:string){
      return (await db.query<{id:string;title:string}>(`SELECT s.id,s.title FROM protocol_stages s JOIN protocol_versions v ON v.id=s.version_id
        JOIN protocol_templates t ON t.id=v.template_id WHERE v.id=$1 AND v.published_at IS NOT NULL
        AND (t.scope='GLOBAL' OR (t.scope='PERSONAL' AND t.owner_psychologist_id=$2)) ORDER BY s.position,s.id`,[versionId,owner])).rows
    },
    async duplicate(owner:string,cardId:string,key:DuplicateKey){
      const args=[cardId,owner,key.versionId,key.protocolVersionId,key.stageId,key.date]
      const sql=key.source==='BUILT_IN'?`
        SELECT EXISTS(SELECT 1 FROM client_historical_results h
          WHERE h.card_id=$1 AND h.owner_psychologist_id=$2 AND h.test_version_id=$3 AND h.protocol_version_id=$4 AND h.stage_id=$5 AND h.actual_date=$6::date
          UNION ALL SELECT 1 FROM client_test_attempts t JOIN client_test_assignments a ON a.id=t.assignment_id
          JOIN client_test_results r ON r.attempt_id=t.id AND r.assignment_id=a.id AND r.test_version_id=t.test_version_id
          LEFT JOIN client_test_attempt_completion_context cc ON cc.attempt_id=t.id AND cc.card_id=a.card_id
          WHERE a.card_id=$1 AND a.owner_psychologist_id=$2 AND t.status='SUBMITTED' AND t.test_version_id=$3 AND COALESCE(cc.protocol_version_id,t.protocol_version_id)=$4 AND COALESCE(cc.stage_id,t.stage_id)=$5
          AND (t.submitted_at AT TIME ZONE a.time_zone)::date=$6::date) duplicate`:`
        SELECT EXISTS(SELECT 1 FROM client_external_historical_results h
          WHERE h.card_id=$1 AND h.owner_psychologist_id=$2 AND h.method_version_id=$3 AND h.protocol_version_id=$4 AND h.stage_id=$5 AND h.actual_date=$6::date
          UNION ALL SELECT 1 FROM client_external_results r JOIN client_test_assignments a ON a.id=r.assignment_id
          WHERE a.card_id=$1 AND a.owner_psychologist_id=$2 AND r.method_version_id=$3 AND r.protocol_version_id=$4 AND r.stage_id=$5 AND r.actual_date=$6::date) duplicate`
      return (await db.query<{duplicate:boolean}>(sql,args)).rows[0]!.duplicate
    }
  }
}
