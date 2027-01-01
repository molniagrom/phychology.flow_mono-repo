import type {PoolClient} from 'pg'
import type {IntakeAnswers,IntakePatch} from './intake.schemas.js'
export type IntakeRow={status:'DRAFT'|'SUBMITTED';revision:number;position:number;answers:unknown;submittedAt:Date|null}
const fields='status,revision,position,answers,submitted_at AS "submittedAt"'
export function intakeQueries(db:PoolClient){
  return {
    async membership(clientId:string,membershipId:string,lock:boolean){
      return (await db.query<{cardId:string}>(`SELECT c.id AS "cardId" FROM client_memberships m JOIN client_cards c ON c.id=m.card_id
        JOIN client_invitations i ON i.id=m.invitation_id AND i.card_id=c.id
        WHERE m.id=$1 AND m.client_id=$2 AND i.consumed_at IS NOT NULL AND i.revoked_at IS NULL${lock?' FOR UPDATE OF c,m':''}`,[membershipId,clientId])).rows[0]
    },
    async row(membershipId:string,cardId:string,lock:boolean){
      return (await db.query<IntakeRow>(`SELECT ${fields} FROM client_intakes WHERE membership_id=$1 AND card_id=$2${lock?' FOR UPDATE':''}`,[membershipId,cardId])).rows[0]
    },
    async create(membershipId:string,cardId:string,input:IntakePatch){
      return (await db.query<IntakeRow>(`INSERT INTO client_intakes(membership_id,card_id,revision,position,answers) VALUES($1,$2,1,$3,$4::jsonb) RETURNING ${fields}`,[membershipId,cardId,input.position,JSON.stringify(input.answers)])).rows[0]
    },
    async patch(membershipId:string,cardId:string,input:IntakePatch){
      return (await db.query<IntakeRow>(`UPDATE client_intakes SET position=$4,answers=$5::jsonb,revision=revision+1 WHERE membership_id=$1 AND card_id=$2 AND revision=$3 AND status='DRAFT' RETURNING ${fields}`,[membershipId,cardId,input.expectedRevision,input.position,JSON.stringify(input.answers)])).rows[0]
    },
    async submit(membershipId:string,cardId:string,revision:number,answers:IntakeAnswers){
      return (await db.query<IntakeRow>(`UPDATE client_intakes SET status='SUBMITTED',answers=$4::jsonb,revision=revision+1 WHERE membership_id=$1 AND card_id=$2 AND revision=$3 AND status='DRAFT' RETURNING ${fields}`,[membershipId,cardId,revision,JSON.stringify(answers)])).rows[0]
    },
    async psych(owner:string,cardId:string){
      return (await db.query<{status:'NOT_STARTED'|'DRAFT'|'SUBMITTED';answers:unknown;submittedAt:Date|null}>(`SELECT COALESCE(r.status,'NOT_STARTED') status,
        CASE WHEN r.status='SUBMITTED' THEN r.answers ELSE NULL END answers,CASE WHEN r.status='SUBMITTED' THEN r.submitted_at ELSE NULL END AS "submittedAt"
        FROM client_cards c JOIN client_memberships m ON m.card_id=c.id JOIN client_invitations i ON i.id=m.invitation_id AND i.card_id=c.id
        LEFT JOIN client_intakes r ON r.membership_id=m.id AND r.card_id=c.id
        WHERE c.id=$1 AND c.owner_psychologist_id=$2 AND i.consumed_at IS NOT NULL AND i.revoked_at IS NULL`,[cardId,owner])).rows[0]
    }
  }
}
