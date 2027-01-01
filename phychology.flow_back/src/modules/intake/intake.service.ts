import {isDeepStrictEqual} from 'node:util'
import type {Pool,PoolClient} from 'pg'
import {AuthError} from '../auth/auth.errors.js'
import {authorizePsychSession} from '../auth/psych-lock.service.js'
import {clientIdentityRepository} from '../client-identity/client-identity.repository.js'
import {runAssignmentTransaction} from '../test-assignments/assignment.repository.js'
import {intakeQueries,type IntakeRow} from './intake.repository.js'
import {intakeAnswers,emptyAnswers,completedAnswers,type IntakePatch} from './intake.schemas.js'
const missing=()=>new AuthError(404,'NOT_FOUND','Intake unavailable')
const conflict=()=>new AuthError(409,'INTAKE_CONFLICT','Intake changed; refresh')
const incomplete=()=>new AuthError(422,'INTAKE_INCOMPLETE','Complete all questions')
function dto(row?:IntakeRow){
  if(!row)return {schemaVersion:1 as const,status:'NOT_STARTED' as const,revision:0,position:1,answers:emptyAnswers(),submittedAt:null}
  const parsed=intakeAnswers.safeParse(row.answers);if(!parsed.success)throw missing()
  if(row.status==='SUBMITTED'&&!completedAnswers(parsed.data))throw missing()
  return {schemaVersion:1 as const,status:row.status,revision:row.revision,position:row.position,answers:parsed.data,submittedAt:row.submittedAt?.toISOString()??null}
}
export function intakeService(db:PoolClient){
  const queries=intakeQueries(db),identity=clientIdentityRepository(db)
  async function scope(token:unknown,expected:string|undefined,membershipId:string,lock:boolean){
    const auth=await identity.authorizeAssignmentAccess(token,expected)
    if('failure' in auth)throw new AuthError(auth.failure==='UNAUTHENTICATED'?401:409,auth.failure==='UNAUTHENTICATED'?'UNAUTHENTICATED':'SESSION_CHANGED','Session unavailable')
    const member=await queries.membership(auth.id,membershipId,lock);if(!member)throw missing()
    return member.cardId
  }
  return {
    async get(token:unknown,expected:string|undefined,membershipId:string){
      const cardId=await scope(token,expected,membershipId,false)
      return dto(await queries.row(membershipId,cardId,false))
    },
    async patch(token:unknown,expected:string|undefined,membershipId:string,input:IntakePatch){
      const cardId=await scope(token,expected,membershipId,true),row=await queries.row(membershipId,cardId,true)
      if(!row){if(input.expectedRevision!==0)throw conflict();const inserted=await queries.create(membershipId,cardId,input);if(!inserted)throw conflict();return dto(inserted)}
      if(row.status==='SUBMITTED')throw conflict()
      const same=row.position===input.position&&isDeepStrictEqual(dto(row).answers,input.answers)
      if(input.expectedRevision!==row.revision){if(input.expectedRevision===row.revision-1&&same)return dto(row);throw conflict()}
      if(same)return dto(row)
      const updated=await queries.patch(membershipId,cardId,input);if(!updated)throw conflict();return dto(updated)
    },
    async submit(token:unknown,expected:string|undefined,membershipId:string,revision:number){
      const cardId=await scope(token,expected,membershipId,true),row=await queries.row(membershipId,cardId,true)
      if(!row){if(revision!==0)throw conflict();throw incomplete()}
      if(row.status==='SUBMITTED'){if(revision===row.revision-1)return dto(row);throw conflict()}
      if(revision!==row.revision)throw conflict()
      const answers=completedAnswers(dto(row).answers);if(!answers)throw incomplete()
      const submitted=await queries.submit(membershipId,cardId,revision,answers);if(!submitted)throw conflict()
      return dto(submitted)
    },
    async psych(token:unknown,owner:string,cardId:string){
      await authorizePsychSession(db,token,owner)
      const row=await queries.psych(owner,cardId);if(!row)throw missing()
      if(row.status!=='SUBMITTED')return {schemaVersion:1 as const,status:row.status,submittedAt:null,answers:null}
      const parsed=intakeAnswers.safeParse(row.answers);if(!parsed.success||!completedAnswers(parsed.data)||!row.submittedAt)throw missing()
      return {schemaVersion:1 as const,status:row.status,submittedAt:row.submittedAt.toISOString(),answers:parsed.data}
    }
  }
}
export type IntakeService=ReturnType<typeof intakeService>
export function withIntakeTransaction<T>(pool:Pool,work:(service:IntakeService)=>Promise<T>){return runAssignmentTransaction(pool,db=>work(intakeService(db)))}
