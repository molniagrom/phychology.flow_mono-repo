import type {PoolClient} from 'pg'
export type ImportActor={role:'ADMIN'|'PSYCHOLOGIST';id:string}
export type ImportReceiptRow={templateId:string;createdRevision:number;digest:string}
export function reviewedImportQueries(client:PoolClient){
  return {
    async lock(actor:ImportActor,requestId:string){await client.query("SELECT pg_advisory_xact_lock(hashtextextended('reviewed-test-import-v1:'||$1::text||':'||$2::text||':'||$3::text,0))",[actor.role,actor.id,requestId])},
    async find(actor:ImportActor,requestId:string){return (await client.query<ImportReceiptRow>(`SELECT template_id AS "templateId",created_revision AS "createdRevision",request_digest digest
        FROM test_template_import_receipts WHERE actor_role=$1 AND COALESCE(admin_id,owner_psychologist_id)=$2 AND client_request_id=$3`,[actor.role,actor.id,requestId])).rows[0]},
    async insert(id:string,actor:ImportActor,requestId:string,digest:string,templateId:string,revision:number){
      await client.query(`INSERT INTO test_template_import_receipts(id,actor_role,admin_id,owner_psychologist_id,client_request_id,request_digest,template_id,created_revision)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,[id,actor.role,actor.role==='ADMIN'?actor.id:null,actor.role==='PSYCHOLOGIST'?actor.id:null,requestId,digest,templateId,revision])
    }
  }
}
