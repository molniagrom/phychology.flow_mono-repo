import type {Pool,PoolClient} from 'pg'
import type {Answer} from './attempt.schemas.js'
import type {SeriesRowFields} from '../therapy-domain/series-row.js'
import type {OpeningWindow} from '../therapy-domain/series-schedule.js'
import {seriesColumns} from '../test-assignments/occurrence.repository.js'
export type AssignmentAttemptContext=SeriesRowFields&{
 assignmentId:string;membershipId:string;kind:'BUILT_IN'|'EXTERNAL';versionId:string|null;protocolVersionId:string;stageId:string;isOpen:boolean;timeZone:string
}
export type AttemptRow={
 id:string;assignmentId:string;membershipId:string;versionId:string;slotNo:number;status:'DRAFT'|'SUBMITTED';revision:number;position:number;
 answers:unknown;startedAt:Date;updatedAt:Date;submittedAt:Date|null
}
const assignmentProjection=`
  SELECT a.id AS "assignmentId",m.id AS "membershipId",a.kind,a.test_version_id AS "versionId",
    a.protocol_version_id AS "protocolVersionId",a.stage_id AS "stageId",
    (statement_timestamp() AT TIME ZONE a.time_zone)::date>=a.opens_on AS "isOpen",a.time_zone AS "timeZone",to_char(a.first_date,'YYYY-MM-DD') AS "firstDate",a.early_opening_days AS "earlyOpeningDays", ${seriesColumns}
  FROM client_test_assignments a JOIN client_memberships m ON m.card_id=a.card_id
  JOIN client_invitations i ON i.id=m.invitation_id AND i.card_id=m.card_id
`
const attemptProjection=`
 id,assignment_id AS "assignmentId",membership_id AS "membershipId",test_version_id AS "versionId",slot_no AS "slotNo",
 status,revision,position,answers,started_at AS "startedAt",updated_at AS "updatedAt",submitted_at AS "submittedAt"
`
/** Transaction-bound parameterized SQL only; no HTTP, DTO policy or lifecycle orchestration. */
export function attemptQueries(db:PoolClient){
  return {
    async findClientAssignment(clientId:string,membershipId:string,assignmentId:string,lock:boolean){
      const scope=` WHERE a.id=$1 AND m.id=$2 AND m.client_id=$3 AND i.consumed_at IS NOT NULL AND i.revoked_at IS NULL`
      const params=[assignmentId,membershipId,clientId]
      if(lock){
        // Lock card before assignment to serialize terminal context and stage transitions.
        const card=await db.query(`SELECT c.id FROM client_test_assignments a JOIN client_cards c ON c.id=a.card_id JOIN client_memberships m ON m.card_id=a.card_id JOIN client_invitations i ON i.id=m.invitation_id AND i.card_id=m.card_id`+scope+' FOR UPDATE OF c',params)
        if(!card.rowCount)return undefined
        // Then obtain exact scoped assignment row lock; calculate
        // today and decisions under a fresh READ COMMITTED statement snapshot.
        const locked=await db.query(`SELECT a.id FROM client_test_assignments a JOIN client_memberships m ON m.card_id=a.card_id
          JOIN client_invitations i ON i.id=m.invitation_id AND i.card_id=m.card_id`+scope+' FOR UPDATE OF a',params)
        if(!locked.rowCount)return undefined
      }
      return (await db.query<AssignmentAttemptContext>(assignmentProjection+scope,params)).rows[0]
    },
    async findPsychAssignment(owner:string,cardId:string,assignmentId:string){
      return (await db.query<AssignmentAttemptContext>(assignmentProjection+` WHERE a.id=$1 AND a.card_id=$2 AND a.owner_psychologist_id=$3
        AND i.consumed_at IS NOT NULL AND i.revoked_at IS NULL`,[assignmentId,cardId,owner])).rows[0]
    },
    async findPublishedVersion(versionId:string){
      return (await db.query('SELECT title,author,instructions,questions FROM test_template_versions WHERE id=$1',[versionId])).rows[0]
    },
    async findAttempt(assignmentId:string,membershipId:string,slotNo:number,lock:boolean){
      return (await db.query<AttemptRow>('SELECT '+attemptProjection+' FROM client_test_attempts WHERE assignment_id=$1 AND membership_id=$2 AND slot_no=$3'+(lock?' FOR UPDATE':''),[assignmentId,membershipId,slotNo])).rows[0]
    },
    async findSubmitted(assignmentId:string,membershipId:string,slotNo:number,owner:string,cardId:string){
      return (await db.query<AttemptRow>('SELECT '+attemptProjection+` FROM client_test_attempts t WHERE t.assignment_id=$1 AND t.membership_id=$2 AND t.slot_no=$5 AND status='SUBMITTED'
        AND EXISTS(SELECT 1 FROM client_test_assignments a WHERE a.id=t.assignment_id AND a.card_id=$3 AND a.owner_psychologist_id=$4)`,
      [assignmentId,membershipId,cardId,owner,slotNo])).rows[0]
    },
    async insert(id:string,context:AssignmentAttemptContext,slotNo:number){
      return (await db.query<AttemptRow>(`INSERT INTO client_test_attempts(id,assignment_id,membership_id,test_version_id,protocol_version_id,stage_id,slot_no)
        VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING ${attemptProjection}`,[id,context.assignmentId,context.membershipId,context.versionId,context.protocolVersionId,context.stageId,slotNo])).rows[0]
    },
    async completedOn(attemptId:string){
      return (await db.query<{date:string}>(`SELECT to_char((t.submitted_at AT TIME ZONE a.time_zone)::date,'YYYY-MM-DD') AS date
        FROM client_test_attempts t JOIN client_test_assignments a ON a.id=t.assignment_id WHERE t.id=$1 AND t.status='SUBMITTED'`,[attemptId])).rows[0]?.date
    },
    async insertNextOccurrence(assignmentId:string,slotNo:number,window:OpeningWindow){
      await db.query('INSERT INTO client_test_occurrences(assignment_id,slot_no,planned_date,opens_on) VALUES($1,$2,$3::date,$4::date)',[assignmentId,slotNo,window.plannedDate,window.opensOn])
    },
    async save(row:AttemptRow,revision:number,position:number,answers:Answer[]){
      return (await db.query<AttemptRow>(`UPDATE client_test_attempts SET answers=$5::jsonb,position=$6,revision=revision+1
        WHERE id=$1 AND assignment_id=$2 AND membership_id=$3 AND revision=$4 AND status='DRAFT' RETURNING ${attemptProjection}`,
        [row.id,row.assignmentId,row.membershipId,revision,JSON.stringify(answers),position])).rows[0]
    },
    async submit(row:AttemptRow,revision:number){
      return (await db.query<AttemptRow>(`UPDATE client_test_attempts SET status='SUBMITTED',revision=revision+1
        WHERE id=$1 AND assignment_id=$2 AND membership_id=$3 AND revision=$4 AND status='DRAFT' RETURNING ${attemptProjection}`,
        [row.id,row.assignmentId,row.membershipId,revision])).rows[0]
    },
  }
}
export async function runAttemptTransaction<T>(pool:Pool,work:(db:PoolClient)=>Promise<T>):Promise<T>{
  const db=await pool.connect();let discard=false
  try{
    await db.query('BEGIN ISOLATION LEVEL READ COMMITTED')
    await db.query("SET LOCAL lock_timeout='5s'")
    await db.query("SET LOCAL statement_timeout='10s'")
    const result=await work(db)
    if((await db.query('COMMIT')).command!=='COMMIT')throw new Error('Attempt transaction did not commit')
    return result
  }catch(error){try{await db.query('ROLLBACK')}catch{discard=true};throw error}
  finally{db.release(discard)}
}