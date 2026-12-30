import type {PoolClient} from 'pg'
import type {AssignmentPage} from '../test-assignments/assignment.schemas.js'
import type {HistoricalCreate} from './manual-history.schemas.js'
import type {ResultSnapshot} from '../test-attempts/result.schemas.js'
export type TestDescriptor={versionId:string;templateId:string;versionNumber:number;title:string}
export type HistoricalRow={
  id:string;cardId:string;owner:string;clientRequestId:string;test:TestDescriptor;protocol:{versionId:string;title:string};stage:{id:string;title:string};
  date:string;timeZone:string;visibility:'OWNER_ONLY'|'CLIENT_VISIBLE';enteredAt:Date;released:boolean;snapshot:unknown
}
const projection=`SELECT h.id,h.card_id AS "cardId",h.owner_psychologist_id AS owner,h.client_request_id AS "clientRequestId",
  to_char(h.actual_date,'YYYY-MM-DD') AS date,h.time_zone AS "timeZone",h.visibility,h.entered_at AS "enteredAt",h.snapshot,
  jsonb_build_object('versionId',v.id,'templateId',v.template_id,'versionNumber',v.version_number,'title',v.title) AS test,
  jsonb_build_object('versionId',p.id,'title',p.title) AS protocol,jsonb_build_object('id',s.id,'title',s.title) AS stage,
  l.record_id IS NOT NULL AS released
  FROM client_historical_results h JOIN test_template_versions v ON v.id=h.test_version_id
  JOIN protocol_versions p ON p.id=h.protocol_version_id JOIN protocol_stages s ON s.version_id=p.id AND s.id=h.stage_id
  LEFT JOIN client_historical_result_releases l ON l.record_id=h.id AND l.owner_psychologist_id=h.owner_psychologist_id`
export function manualHistoryQueries(db:PoolClient){
  return {
    async ownedCard(owner:string,cardId:string,lock:boolean){
      return Boolean((await db.query(`SELECT c.id FROM client_cards c JOIN client_memberships m ON m.card_id=c.id
        JOIN client_invitations i ON i.id=m.invitation_id AND i.card_id=c.id
        WHERE c.id=$1 AND c.owner_psychologist_id=$2 AND i.consumed_at IS NOT NULL AND i.revoked_at IS NULL
        ${lock?'FOR UPDATE OF c':''}`,[cardId,owner])).rowCount)
    },
    async versions(owner:string,page:AssignmentPage,kind:'test'|'protocol'){
      const source=kind==='test'?`FROM test_template_versions v JOIN test_templates t ON t.id=v.template_id WHERE v.kind='SCORED'`:
        `FROM protocol_versions v JOIN protocol_templates t ON t.id=v.template_id WHERE v.published_at IS NOT NULL`
      // Fixed internal SQL fragments only; owner, limit, offset parameterized.
      const {rows}=await db.query<{items:TestDescriptor[];total:number}>(`WITH visible AS MATERIALIZED (
        SELECT v.id AS "versionId",v.template_id AS "templateId",v.version_number AS "versionNumber",v.title
        ${source} AND (t.scope='GLOBAL' OR (t.scope='PERSONAL' AND t.owner_psychologist_id=$1))
      ), selected AS (
        SELECT * FROM visible ORDER BY title,"templateId","versionNumber" DESC,"versionId" LIMIT $2 OFFSET $3
      ) SELECT (SELECT count(*)::int FROM visible) total,
        COALESCE((SELECT jsonb_agg(to_jsonb(selected) ORDER BY title,"templateId","versionNumber" DESC,"versionId") FROM selected),'[]'::jsonb) items`,
        [owner,page.limit,(page.page-1)*page.limit])
      return {...rows[0]!,page:page.page,limit:page.limit}
    },
    async version(owner:string,versionId:string){
      return (await db.query<{test:TestDescriptor;questions:unknown;plan:unknown}>(`
        SELECT jsonb_build_object('versionId',v.id,'templateId',v.template_id,'versionNumber',v.version_number,'title',v.title) AS test,v.questions,v.scoring_plan AS plan
        FROM test_template_versions v JOIN test_templates t ON t.id=v.template_id
        WHERE v.id=$1 AND v.kind='SCORED' AND (t.scope='GLOBAL' OR (t.scope='PERSONAL' AND t.owner_psychologist_id=$2))`,
        [versionId,owner])).rows[0]
    },
    async stage(owner:string,protocolVersionId:string,stageId:string){
      return Boolean((await db.query(`SELECT s.id FROM protocol_versions v JOIN protocol_templates p ON p.id=v.template_id
        JOIN protocol_stages s ON s.version_id=v.id WHERE v.id=$1 AND s.id=$2 AND v.published_at IS NOT NULL
        AND (p.scope='GLOBAL' OR (p.scope='PERSONAL' AND p.owner_psychologist_id=$3))`,[protocolVersionId,stageId,owner])).rowCount)
    },
    async today(timeZone:string){
      return (await db.query<{date:string}>(`SELECT to_char((clock_timestamp() AT TIME ZONE name)::date,'YYYY-MM-DD') date
        FROM pg_timezone_names WHERE name=$1`,[timeZone])).rows[0]?.date
    },
    async byRequest(owner:string,cardId:string,requestId:string){
      return (await db.query<HistoricalRow>(projection+' WHERE h.owner_psychologist_id=$1 AND h.card_id=$2 AND h.client_request_id=$3',[owner,cardId,requestId])).rows[0]
    },
    async byId(owner:string,cardId:string,id:string){
      return (await db.query<HistoricalRow>(projection+' WHERE h.owner_psychologist_id=$1 AND h.card_id=$2 AND h.id=$3',[owner,cardId,id])).rows[0]
    },
    async insert(id:string,owner:string,cardId:string,input:HistoricalCreate,snapshot:ResultSnapshot){
      await db.query(`INSERT INTO client_historical_results(id,card_id,owner_psychologist_id,client_request_id,protocol_version_id,stage_id,test_version_id,actual_date,time_zone,visibility,snapshot)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8::date,$9,$10,$11::jsonb)`,
        [id,cardId,owner,input.clientRequestId,input.protocolVersionId,input.stageId,input.testVersionId,input.date,input.timeZone,input.visibility,JSON.stringify(snapshot)])
    },
    async release(owner:string,recordId:string){
      await db.query('INSERT INTO client_historical_result_releases(record_id,owner_psychologist_id) VALUES($1,$2) ON CONFLICT(record_id) DO NOTHING',[recordId,owner])
    },
  }
}