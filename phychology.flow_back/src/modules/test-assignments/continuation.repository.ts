import type {PoolClient} from 'pg'
import type {ContinuationInput} from './assignment.schemas.js'

export type Receipt={sourceAssignmentId:string;assignmentId:string;kind:ContinuationInput['kind'];previousTotal:number;total:number}
export type ContinuationInfo={id:string;templateId:string;templateKind:'SCORED'|'UNSCORED';continuationUsed:boolean;originalTotal:number}

export function continuationQueries(db:PoolClient){
  return {
    async info(owner:string,cardId:string,ids:string[]){
      if(!ids.length)return []
      return (await db.query<ContinuationInfo>(`SELECT a.id,v.template_id AS "templateId",v.kind AS "templateKind",
          EXISTS(SELECT 1 FROM client_test_continuations r WHERE r.source_assignment_id=a.id AND r.previous_total=a.total_slots) AS "continuationUsed",
          COALESCE((SELECT min(r.previous_total) FROM client_test_continuations r
            WHERE r.source_assignment_id=a.id AND r.kind='EXTEND'),a.total_slots) AS "originalTotal"
        FROM client_test_assignments a JOIN test_template_versions v ON v.id=a.test_version_id
        WHERE a.owner_psychologist_id=$1 AND a.card_id=$2 AND a.id=ANY($3::uuid[])`,[owner,cardId,ids])).rows
    },
    async today(timeZone:string){
      return (await db.query<{today:string}>(`SELECT to_char((statement_timestamp() AT TIME ZONE $1)::date,'YYYY-MM-DD') AS today`,[timeZone])).rows[0].today
    },
    async replay(owner:string,cardId:string,requestId:string){
      return (await db.query<Receipt&{inputHash:string}>(`SELECT source_assignment_id AS "sourceAssignmentId",
        assignment_id AS "assignmentId",kind,previous_total AS "previousTotal",total,input_hash AS "inputHash"
        FROM client_test_continuations WHERE owner_psychologist_id=$1 AND card_id=$2 AND client_request_id=$3`,
        [owner,cardId,requestId])).rows[0]
    },
    async insert(owner:string,cardId:string,requestId:string,previewHash:string,inputHash:string,receipt:Receipt){
      await db.query(`INSERT INTO client_test_continuations
        (owner_psychologist_id,card_id,client_request_id,preview_hash,input_hash,source_assignment_id,assignment_id,kind,previous_total,total)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,[owner,cardId,requestId,previewHash,inputHash,
          receipt.sourceAssignmentId,receipt.assignmentId,receipt.kind,receipt.previousTotal,receipt.total])
    },
  }
}
