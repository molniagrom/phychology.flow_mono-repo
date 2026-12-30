import type {PoolClient} from 'pg'
import type {AssignmentPage} from '../test-assignments/assignment.schemas.js'
import type {ExternalValue} from '../external-results/external.schemas.js'
import type {MethodRow} from '../external-results/external.repository.js'
import type {ExternalHistoricalCreate} from './external-history.schemas.js'
import type {TestDescriptor} from './manual-history.repository.js'
type HistoricalRow={
  id:string;date:string;timeZone:string;visibility:'OWNER_ONLY'|'CLIENT_VISIBLE';enteredAt:Date;released:boolean;values:unknown;
  test:TestDescriptor;protocol:{versionId:string;title:string};stage:{id:string;title:string};
}
const projection=`SELECT h.id,to_char(h.actual_date,'YYYY-MM-DD') date,h.time_zone "timeZone",h.visibility,h.entered_at "enteredAt",h.values_snapshot AS values,
  jsonb_build_object('versionId',v.id,'templateId',v.method_id,'versionNumber',v.version_number,'title',v.title) AS test,
  jsonb_build_object('versionId',p.id,'title',p.title) AS protocol,jsonb_build_object('id',s.id,'title',s.title) AS stage,
  l.record_id IS NOT NULL AS released
  FROM client_external_historical_results h JOIN external_method_versions v ON v.id=h.method_version_id
  JOIN external_methods m ON m.id=v.method_id AND m.owner_psychologist_id=h.owner_psychologist_id
  JOIN protocol_versions p ON p.id=h.protocol_version_id JOIN protocol_stages s ON s.version_id=p.id AND s.id=h.stage_id
  LEFT JOIN client_external_historical_result_releases l ON l.record_id=h.id AND l.owner_psychologist_id=h.owner_psychologist_id`
export function externalHistoryQueries(db:PoolClient){
  return {
    async versions(owner:string,page:AssignmentPage){
      const {rows}=await db.query<{items:MethodRow[];total:number}>(`WITH visible AS MATERIALIZED (
        SELECT m.id AS "methodId",v.id AS "versionId",v.version_number AS "versionNumber",v.title,v.fields
        FROM external_method_versions v JOIN external_methods m ON m.id=v.method_id WHERE m.owner_psychologist_id=$1
      ), selected AS (SELECT * FROM visible ORDER BY title,"methodId","versionNumber" DESC,"versionId" LIMIT $2 OFFSET $3)
      SELECT (SELECT count(*)::int FROM visible) total,
        COALESCE((SELECT jsonb_agg(to_jsonb(selected) ORDER BY title,"methodId","versionNumber" DESC,"versionId") FROM selected),'[]'::jsonb) items`,
        [owner,page.limit,(page.page-1)*page.limit])
      return {...rows[0]!,page:page.page,limit:page.limit}
    },
    async byRequest(owner:string,cardId:string,requestId:string){
      return (await db.query<HistoricalRow>(projection+' WHERE h.owner_psychologist_id=$1 AND h.card_id=$2 AND h.client_request_id=$3',[owner,cardId,requestId])).rows[0]
    },
    async byId(owner:string,cardId:string,id:string){
      return (await db.query<HistoricalRow>(projection+' WHERE h.owner_psychologist_id=$1 AND h.card_id=$2 AND h.id=$3',[owner,cardId,id])).rows[0]
    },
    async insert(id:string,owner:string,cardId:string,input:ExternalHistoricalCreate,values:ExternalValue[]){
      await db.query(`INSERT INTO client_external_historical_results(id,card_id,owner_psychologist_id,client_request_id,protocol_version_id,stage_id,method_version_id,actual_date,time_zone,visibility,values_snapshot)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8::date,$9,$10,$11::jsonb)`,
        [id,cardId,owner,input.clientRequestId,input.protocolVersionId,input.stageId,input.methodVersionId,input.date,input.timeZone,input.visibility,JSON.stringify(values)])
    },
    async release(owner:string,id:string){
      await db.query('INSERT INTO client_external_historical_result_releases(record_id,owner_psychologist_id) VALUES($1,$2) ON CONFLICT(record_id) DO NOTHING',[id,owner])
    },
  }
}
