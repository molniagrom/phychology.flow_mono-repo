import type {PoolClient} from 'pg'
export type CardStageState={protocolVersionId:string;currentStageId:string;stageRevision:number}
export type StageTransitionInput={clientRequestId:string;expectedStageRevision:number;targetStageId:string}
export type StageTransitionRow={id:string;protocolVersionId:string;fromStageId:string;toStageId:string;fromRevision:number;toRevision:number;changedAt:Date}
const projection=`id,protocol_version_id AS "protocolVersionId",from_stage_id AS "fromStageId",to_stage_id AS "toStageId",
  from_revision AS "fromRevision",to_revision AS "toRevision",changed_at AS "changedAt"`
export function stageTransitionQueries(db:PoolClient){
  return {
    async card(owner:string,cardId:string,lock:boolean){
      return (await db.query<CardStageState>(`SELECT c.protocol_version_id AS "protocolVersionId",c.stage_id AS "currentStageId",c.stage_revision AS "stageRevision"
        FROM client_cards c JOIN client_memberships m ON m.card_id=c.id JOIN client_invitations i ON i.id=m.invitation_id AND i.card_id=c.id
        WHERE c.id=$1 AND c.owner_psychologist_id=$2 AND i.consumed_at IS NOT NULL AND i.revoked_at IS NULL${lock?' FOR UPDATE OF c':''}`,[cardId,owner])).rows[0]
    },
    async stages(protocolVersionId:string){
      return (await db.query<{id:string;title:string;position:number}>(`SELECT s.id,s.title,s.position FROM protocol_stages s
        JOIN protocol_versions v ON v.id=s.version_id AND v.published_at IS NOT NULL WHERE s.version_id=$1 ORDER BY s.position`,[protocolVersionId])).rows
    },
    async replay(owner:string,cardId:string,requestId:string){
      return (await db.query<StageTransitionRow>(`SELECT ${projection} FROM client_card_stage_transitions WHERE card_id=$1 AND owner_psychologist_id=$2 AND client_request_id=$3`,[cardId,owner,requestId])).rows[0]
    },
    async insert(id:string,owner:string,cardId:string,card:CardStageState,input:StageTransitionInput){
      return (await db.query<StageTransitionRow>(`INSERT INTO client_card_stage_transitions(id,card_id,owner_psychologist_id,client_request_id,protocol_version_id,from_stage_id,to_stage_id,from_revision,to_revision)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$8+1) RETURNING ${projection}`,[id,cardId,owner,input.clientRequestId,card.protocolVersionId,card.currentStageId,input.targetStageId,card.stageRevision])).rows[0]
    }
  }
}
