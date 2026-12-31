import type {PoolClient} from 'pg'
import type {RecommendationItem} from './stage-recommendation.schemas.js'
export type LogicalSource={logicalId:string;title:string;versionNumber:number;templateKind?:'SCORED'|'UNSCORED'}
export type ConfirmationReceipt={requestDigest:string;createdAssignmentIds:string[];continuedAssignmentIds:string[];finishedAssignmentIds:string[]}
export function recommendationQueries(db:PoolClient){
  return {
    async stage(owner:string,versionId:string,stageId:string){
      return Boolean((await db.query(`SELECT 1 FROM protocol_stages s JOIN protocol_versions v ON v.id=s.version_id
        JOIN protocol_templates t ON t.id=v.template_id WHERE v.id=$2 AND s.id=$3 AND v.published_at IS NOT NULL
        AND (t.scope='GLOBAL' OR (t.scope='PERSONAL' AND t.owner_psychologist_id=$1))`,[owner,versionId,stageId])).rowCount)
    },
    async lockConfig(owner:string,versionId:string,stageId:string){
      await db.query("SELECT pg_advisory_xact_lock(hashtextextended('stage-recommendations-v1:'||$1::text||':'||$2::text||':'||$3::text,0))",[owner,versionId,stageId])
    },
    async config(owner:string,versionId:string,stageId:string){
      return (await db.query<{revision:number;items:unknown}>(`SELECT revision,items FROM psychologist_stage_recommendations WHERE owner_psychologist_id=$1 AND protocol_version_id=$2 AND stage_id=$3`,[owner,versionId,stageId])).rows[0]??{revision:0,items:[]}
    },
    async save(owner:string,versionId:string,stageId:string,revision:number,items:RecommendationItem[]){
      return (await db.query<{revision:number}>(`INSERT INTO psychologist_stage_recommendations(owner_psychologist_id,protocol_version_id,stage_id,revision,items)
        VALUES($1,$2,$3,$4,$5::jsonb) ON CONFLICT(owner_psychologist_id,protocol_version_id,stage_id)
        DO UPDATE SET revision=EXCLUDED.revision,items=EXCLUDED.items,updated_at=clock_timestamp() RETURNING revision`,[owner,versionId,stageId,revision,JSON.stringify(items)])).rows[0]!.revision
    },
    async logical(owner:string,item:RecommendationItem):Promise<LogicalSource|undefined>{
      if(item.kind==='BUILT_IN')return (await db.query<LogicalSource>(`SELECT t.id AS "logicalId",v.title,v.version_number AS "versionNumber",v.kind AS "templateKind"
        FROM test_template_versions v JOIN test_templates t ON t.id=v.template_id WHERE v.id=$2 AND (t.scope='GLOBAL' OR (t.scope='PERSONAL' AND t.owner_psychologist_id=$1))`,[owner,item.versionId])).rows[0]
      return (await db.query<LogicalSource>(`SELECT m.id AS "logicalId",v.title,v.version_number AS "versionNumber" FROM external_method_versions v JOIN external_methods m ON m.id=v.method_id WHERE v.id=$2 AND m.owner_psychologist_id=$1`,[owner,item.methodVersionId])).rows[0]
    },
    async lockMatches(owner:string,cardId:string,builtIds:string[],externalIds:string[]){
      return (await db.query<{id:string;logicalId:string;kind:'BUILT_IN'|'EXTERNAL'}>(`SELECT a.id,a.kind,COALESCE(v.template_id,e.method_id) AS "logicalId"
       FROM client_test_assignments a LEFT JOIN test_template_versions v ON v.id=a.test_version_id
       LEFT JOIN external_method_versions e ON e.id=a.external_method_version_id
       WHERE a.owner_psychologist_id=$1 AND a.card_id=$2 AND ((a.kind='BUILT_IN' AND v.template_id=ANY($3::uuid[])) OR
        (a.kind='EXTERNAL' AND e.method_id=ANY($4::uuid[])))
       AND NOT EXISTS(SELECT 1 FROM client_test_assignment_finishes f WHERE f.assignment_id=a.id)
       AND ((a.kind='BUILT_IN' AND (SELECT count(*) FROM client_test_attempts t WHERE t.assignment_id=a.id AND t.status='SUBMITTED')<a.total_slots) OR
        (a.kind='EXTERNAL' AND NOT EXISTS(SELECT 1 FROM client_external_results r WHERE r.assignment_id=a.id)))
       ORDER BY a.id LIMIT 201 FOR UPDATE OF a`,[owner,cardId,builtIds,externalIds])).rows
    },
    async receipt(transitionId:string){
      return (await db.query<ConfirmationReceipt>(`SELECT request_digest AS "requestDigest",created_assignment_ids AS "createdAssignmentIds",
        continued_assignment_ids AS "continuedAssignmentIds",finished_assignment_ids AS "finishedAssignmentIds"
        FROM client_stage_transition_confirmations WHERE transition_id=$1`,[transitionId])).rows[0]
    },
    async insertReceipt(transitionId:string,digest:string,created:string[],continued:string[],finished:string[]){
      await db.query('INSERT INTO client_stage_transition_confirmations(transition_id,request_digest,created_assignment_ids,continued_assignment_ids,finished_assignment_ids) VALUES($1,$2,$3,$4,$5)',[transitionId,digest,created,continued,finished])
    },
    async finish(transitionId:string,assignmentId:string){
      await db.query('INSERT INTO client_test_assignment_finishes(assignment_id,transition_id) VALUES($1,$2)',[assignmentId,transitionId])
    }
  }
}
