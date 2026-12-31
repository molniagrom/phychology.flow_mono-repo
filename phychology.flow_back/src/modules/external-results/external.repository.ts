import type {PoolClient} from 'pg'
import type {AssignmentPage} from '../test-assignments/assignment.schemas.js'
import type {MethodField,ExternalValue,ResultCreate,ResultCorrect} from './external.schemas.js'
export type MethodDescriptor={methodId:string;versionId:string;versionNumber:number;title:string}
export type MethodRow=MethodDescriptor&{fields:unknown}
export type Actor={role:'PSYCHOLOGIST'|'CLIENT';id:string}
export type ExternalContext={assignmentId:string;occurrenceId:string;membershipId:string;methodVersionId:string;ownerId:string;clientId:string;protocolVersionId:string;stageId:string;opensOn:string;today:string;finishedAt:Date|null}
type ResultRow={recordId:string;revision:number;date:string;enteredAt:Date;authorRole:Actor['role'];authorId:string;requestId:string;method:MethodDescriptor;protocol:{versionId:string;title:string};stage:{id:string;title:string};initialValues:unknown;values:unknown}
type CorrectionRow={revision:number;actorRole:Actor['role'];actorId:string;values:unknown}
const methodProjection=`m.id AS "methodId",v.id AS "versionId",v.version_number AS "versionNumber",v.title,v.fields`
export function externalQueries(db:PoolClient){
  return {
    async method(owner:string,versionId:string){
      return (await db.query<MethodRow>(`SELECT ${methodProjection} FROM external_method_versions v JOIN external_methods m ON m.id=v.method_id
        WHERE m.owner_psychologist_id=$1 AND v.id=$2`,[owner,versionId])).rows[0]
    },
    async listMethods(owner:string,page:AssignmentPage){
      const {rows}=await db.query<{items:MethodRow[];total:number}>(`WITH visible AS MATERIALIZED (
        SELECT ${methodProjection} FROM external_methods m JOIN LATERAL (SELECT * FROM external_method_versions WHERE method_id=m.id ORDER BY version_number DESC LIMIT 1) v ON true
        WHERE m.owner_psychologist_id=$1
      ), selected AS (SELECT * FROM visible ORDER BY title,"methodId" LIMIT $2 OFFSET $3)
      SELECT (SELECT count(*)::int FROM visible) total,COALESCE((SELECT jsonb_agg(to_jsonb(selected) ORDER BY title,"methodId") FROM selected),'[]'::jsonb) items`,
        [owner,page.limit,(page.page-1)*page.limit])
      return {...rows[0]!,page:page.page,limit:page.limit}
    },
    async createMethod(owner:string,id:string){
      return Boolean((await db.query('INSERT INTO external_methods(id,owner_psychologist_id) VALUES($1,$2) ON CONFLICT(id) DO NOTHING',[id,owner])).rowCount)
    },
    async firstMethod(owner:string,id:string){
      return (await db.query<MethodRow>(`SELECT ${methodProjection} FROM external_method_versions v JOIN external_methods m ON m.id=v.method_id WHERE m.id=$1 AND m.owner_psychologist_id=$2 AND v.version_number=1`,[id,owner])).rows[0]
    },
    async lockMethod(owner:string,methodId:string){
      if(!(await db.query('SELECT id FROM external_methods WHERE id=$1 AND owner_psychologist_id=$2 FOR UPDATE',[methodId,owner])).rowCount)return undefined
      return (await db.query<{versionId:string;versionNumber:number}>('SELECT id AS "versionId",version_number AS "versionNumber" FROM external_method_versions WHERE method_id=$1 ORDER BY version_number DESC LIMIT 1',[methodId])).rows[0]
    },
    async insertVersion(id:string,methodId:string,versionNumber:number,title:string,fields:MethodField[]){
      await db.query('INSERT INTO external_method_versions(id,method_id,version_number,title,fields) VALUES($1,$2,$3,$4,$5::jsonb)',[id,methodId,versionNumber,title,JSON.stringify(fields)])
    },
    async context(actor:Actor,scopeId:string,assignmentId:string,lock:boolean){
      const where=` WHERE a.id=$1 AND a.kind='EXTERNAL' AND a.schedule_mode='single' AND a.external_method_version_id IS NOT NULL
        AND i.consumed_at IS NOT NULL AND i.revoked_at IS NULL AND ${actor.role==='CLIENT'?'m.id=$2 AND m.client_id=$3':'c.id=$2 AND c.owner_psychologist_id=$3'}`
      const joins=` FROM client_test_assignments a JOIN client_cards c ON c.id=a.card_id AND c.owner_psychologist_id=a.owner_psychologist_id
        JOIN client_memberships m ON m.card_id=c.id JOIN client_invitations i ON i.id=m.invitation_id AND i.card_id=c.id
        JOIN client_test_occurrences o ON o.assignment_id=a.id AND o.slot_no=1
        JOIN external_method_versions v ON v.id=a.external_method_version_id JOIN external_methods e ON e.id=v.method_id AND e.owner_psychologist_id=c.owner_psychologist_id`
      const params=[assignmentId,scopeId,actor.id]
      if(lock){
        // Lock card before assignment, preserving existing create lock order.
        if(!(await db.query('SELECT c.id'+joins+where+' FOR UPDATE OF c',params)).rowCount)return undefined
        if(!(await db.query('SELECT a.id'+joins+where+' FOR UPDATE OF a',params)).rowCount)return undefined
      }
      return (await db.query<ExternalContext>(`SELECT a.id AS "assignmentId",o.id AS "occurrenceId",m.id AS "membershipId",v.id AS "methodVersionId",
        c.owner_psychologist_id AS "ownerId",m.client_id AS "clientId",c.protocol_version_id AS "protocolVersionId",c.stage_id AS "stageId",(SELECT f.finished_at FROM client_test_assignment_finishes f WHERE f.assignment_id=a.id) AS "finishedAt",
        to_char(a.opens_on,'YYYY-MM-DD') AS "opensOn",to_char((clock_timestamp() AT TIME ZONE a.time_zone)::date,'YYYY-MM-DD') today`+joins+where,params)).rows[0]
    },
    async result(context:ExternalContext){
      return (await db.query<ResultRow>(`SELECT r.id AS "recordId",COALESCE(k.revision,1) revision,to_char(r.actual_date,'YYYY-MM-DD') date,r.entered_at AS "enteredAt",
        r.author_role AS "authorRole",COALESCE(r.author_psychologist_id,r.author_client_id) AS "authorId",r.client_request_id AS "requestId",
        jsonb_build_object('methodId',v.method_id,'versionId',v.id,'versionNumber',v.version_number,'title',v.title) AS method,
        jsonb_build_object('versionId',p.id,'title',p.title) AS protocol,jsonb_build_object('id',s.id,'title',s.title) AS stage,
        r.values_snapshot AS "initialValues",COALESCE(k.values_snapshot,r.values_snapshot) AS values
        FROM client_external_results r JOIN external_method_versions v ON v.id=r.method_version_id
        JOIN protocol_versions p ON p.id=r.protocol_version_id JOIN protocol_stages s ON s.version_id=p.id AND s.id=r.stage_id
        LEFT JOIN LATERAL (SELECT revision,values_snapshot FROM client_external_result_corrections WHERE record_id=r.id ORDER BY revision DESC LIMIT 1) k ON true
        WHERE r.assignment_id=$1 AND r.occurrence_id=$2 AND r.membership_id=$3 AND r.method_version_id=$4`,
        [context.assignmentId,context.occurrenceId,context.membershipId,context.methodVersionId])).rows[0]
    },
    async insertResult(id:string,context:ExternalContext,actor:Actor,input:ResultCreate,values:ExternalValue[]){
      await db.query(`INSERT INTO client_external_results(id,assignment_id,occurrence_id,slot_no,method_version_id,membership_id,protocol_version_id,stage_id,author_role,author_psychologist_id,author_client_id,client_request_id,actual_date,values_snapshot)
        VALUES($1,$2,$3,1,$4,$5,$6,$7,$8,$9,$10,$11,$12::date,$13::jsonb)`,
        [id,context.assignmentId,context.occurrenceId,context.methodVersionId,context.membershipId,context.protocolVersionId,context.stageId,actor.role,
          actor.role==='PSYCHOLOGIST'?actor.id:null,actor.role==='CLIENT'?actor.id:null,input.clientRequestId,input.date,JSON.stringify(values)])
    },
    async correction(recordId:string,requestId:string){
      return (await db.query<CorrectionRow>(`SELECT revision,actor_role AS "actorRole",COALESCE(actor_psychologist_id,actor_client_id) AS "actorId",values_snapshot AS values
        FROM client_external_result_corrections WHERE record_id=$1 AND client_request_id=$2`,[recordId,requestId])).rows[0]
    },
    async insertCorrection(recordId:string,actor:Actor,input:ResultCorrect,previous:ExternalValue[],values:ExternalValue[]){
      await db.query(`INSERT INTO client_external_result_corrections(record_id,revision,actor_role,actor_psychologist_id,actor_client_id,client_request_id,previous_values,values_snapshot)
        VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb)`,
        [recordId,input.expectedRevision+1,actor.role,actor.role==='PSYCHOLOGIST'?actor.id:null,actor.role==='CLIENT'?actor.id:null,input.clientRequestId,JSON.stringify(previous),JSON.stringify(values)])
    },
  }
}