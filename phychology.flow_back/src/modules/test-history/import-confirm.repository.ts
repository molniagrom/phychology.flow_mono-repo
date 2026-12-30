import type {PoolClient} from 'pg'
export type ImportedRecord={rowNumber:number;source:'MANUAL_HISTORY'|'EXTERNAL_HISTORY';recordId:string}
type BatchRow={batchId:string;requestDigest:string;insertedCount:number;records:ImportedRecord[]}
export function importConfirmQueries(db:PoolClient){
  return {
    async existing(owner:string,cardId:string,requestId:string){
      return (await db.query<BatchRow>(`SELECT b.id "batchId",b.request_digest "requestDigest",b.inserted_count "insertedCount",
        COALESCE(jsonb_agg(jsonb_build_object('rowNumber',i.row_number,'source',CASE WHEN i.historical_record_id IS NOT NULL THEN 'MANUAL_HISTORY' ELSE 'EXTERNAL_HISTORY' END,
          'recordId',COALESCE(i.historical_record_id,i.external_historical_record_id)) ORDER BY i.row_number) FILTER(WHERE i.batch_id IS NOT NULL),'[]'::jsonb) records
        FROM client_history_import_batches b LEFT JOIN client_history_import_items i ON i.batch_id=b.id
        WHERE b.card_id=$1 AND b.owner_psychologist_id=$2 AND b.batch_request_id=$3 GROUP BY b.id`,[cardId,owner,requestId])).rows[0]
    },
    async batch(id:string,owner:string,cardId:string,requestId:string,digest:string,count:number){
      await db.query('INSERT INTO client_history_import_batches(id,owner_psychologist_id,card_id,batch_request_id,request_digest,inserted_count) VALUES($1,$2,$3,$4,$5,$6)',[id,owner,cardId,requestId,digest,count])
    },
    async item(batchId:string,record:ImportedRecord){
      await db.query('INSERT INTO client_history_import_items(batch_id,row_number,historical_record_id,external_historical_record_id) VALUES($1,$2,$3,$4)',[batchId,record.rowNumber,record.source==='MANUAL_HISTORY'?record.recordId:null,record.source==='EXTERNAL_HISTORY'?record.recordId:null])
    }
  }
}
