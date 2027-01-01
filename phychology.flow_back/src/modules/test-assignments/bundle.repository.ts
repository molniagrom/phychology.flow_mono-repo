import type {PoolClient} from 'pg'
export type BundleReceipt={batchId:string;assignmentIds:string[]}
export type SourceIdentity={templateId:string|null;catalogId:string|null;url:string|null}
export function bundleQueries(db:PoolClient){
  return {
    async replay(owner:string,cardId:string,requestId:string){
      return (await db.query<BundleReceipt&{digest:string}>(`SELECT id AS "batchId",assignment_ids AS "assignmentIds",request_digest AS digest
        FROM client_test_bundle_receipts WHERE owner_psychologist_id=$1 AND card_id=$2 AND client_request_id=$3`,[owner,cardId,requestId])).rows[0]
    },
    async insert(owner:string,cardId:string,clientRequestId:string,stageRevision:number,digest:string,receipt:BundleReceipt){
      await db.query(`INSERT INTO client_test_bundle_receipts(id,owner_psychologist_id,card_id,client_request_id,stage_revision,request_digest,assignment_ids)
        VALUES($1,$2,$3,$4,$5,$6,$7)`,[receipt.batchId,owner,cardId,clientRequestId,stageRevision,digest,receipt.assignmentIds])
    },
    async lockCatalogVersions(ids:string[]){
      if(!ids.length)return []
      return (await db.query<{versionId:string;catalogId:string;url:string}>(`SELECT v.id AS "versionId",t.id AS "catalogId",v.url
        FROM external_catalog_test_versions v JOIN external_catalog_tests t ON t.id=v.test_id
        WHERE v.id=ANY($1::uuid[]) AND t.status='ACTIVE' AND t.current_version_id=v.id ORDER BY t.id FOR UPDATE OF t`,[ids])).rows
    },
    async templateIdentities(owner:string,ids:string[]){
      if(!ids.length)return []
      return (await db.query<{versionId:string;templateId:string}>(`SELECT v.id AS "versionId",t.id AS "templateId"
        FROM test_template_versions v JOIN test_templates t ON t.id=v.template_id
        WHERE v.id=ANY($2::uuid[]) AND (t.scope='GLOBAL' OR (t.scope='PERSONAL' AND t.owner_psychologist_id=$1))`,[owner,ids])).rows
    },
    async matchingAssignments(owner:string,cardId:string,templates:string[],catalogs:string[],urls:string[]){
      return (await db.query<{id:string}>(`SELECT a.id FROM client_test_assignments a
        LEFT JOIN test_template_versions v ON v.id=a.test_version_id
        LEFT JOIN external_catalog_test_versions e ON e.id=a.external_catalog_version_id
        WHERE a.owner_psychologist_id=$1 AND a.card_id=$2
        AND (v.template_id=ANY($3::uuid[]) OR e.test_id=ANY($4::uuid[]) OR a.external_url=ANY($5::text[]))
        ORDER BY a.id LIMIT 201 FOR UPDATE OF a`,[owner,cardId,templates,catalogs,urls])).rows
    }
  }
}
