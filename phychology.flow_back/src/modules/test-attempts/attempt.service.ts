import {randomUUID} from 'node:crypto'
import {isDeepStrictEqual} from 'node:util'
import {hashSessionToken,isSessionToken} from '../auth/session.js'
import {assignmentQueries} from '../test-assignments/assignment.repository.js'
import {scoreSubmission} from '../test-templates/scoring-authoring.service.js'
import {ScoringError} from '../therapy-domain/scoring.js'
import {resultQueries} from './result.repository.js'
import {resultSnapshot} from './result.schemas.js'
import type {Pool,PoolClient} from 'pg'
import {clientIdentityRepository} from '../client-identity/client-identity.repository.js'
import {draftContentSchema,publicationContent,type Question} from '../test-templates/test-template.schemas.js'
import {answersSchema,type Answer,type AttemptSave} from './attempt.schemas.js'
import {attemptQueries,runAttemptTransaction,type AssignmentAttemptContext,type AttemptRow} from './attempt.repository.js'
import {storedSchedule} from '../therapy-domain/series-row.js'
import {seriesState,type OccurrenceDto} from '../therapy-domain/series-state.js'
import {regularOccurrenceWindow} from '../therapy-domain/series-schedule.js'

type ErrorCode='NOT_FOUND'|'UNAUTHENTICATED'|'SESSION_CHANGED'|'ASSIGNMENT_NOT_OPEN'|'VALIDATION_ERROR'|'ATTEMPT_CONFLICT'|'ATTEMPT_INCOMPLETE'|'OCCURRENCE_NOT_CURRENT'|'ASSIGNMENT_FINISHED'|'OCCURRENCE_PAUSED'
export class AttemptError extends Error{
  constructor(public readonly code:ErrorCode,public readonly fields?:Record<string,string>){super(code)}
}
function canonicalAnswers(answers:unknown,questions:Question[]):Answer[]|null{
  const parsed=answersSchema.safeParse(answers)
  if(!parsed.success)return null
  const byId=new Map(parsed.data.map(answer=>[answer.questionId,answer]))
  const canonical:Answer[]=[]
  for(const question of questions){
    const answer=byId.get(question.id)
    if(!answer)continue
    if(answer.type!==question.type)return null
    if(answer.type==='SINGLE_CHOICE'&&question.type==='SINGLE_CHOICE'&&answer.value>=question.options.length)return null
    if(answer.type==='NUMBER'&&question.type==='NUMBER'&&
      ((question.min!==null&&answer.value<question.min)||(question.max!==null&&answer.value>question.max)))return null
    canonical.push(answer);byId.delete(question.id)
  }
  return byId.size===0?canonical:null
}
function missingRequired(answers:Answer[],questions:Question[]):Record<string,string>{
  const ids=new Set(answers.map(answer=>answer.questionId))
  return Object.fromEntries(questions.filter(question=>question.required&&!ids.has(question.id)).map(question=>[question.id,'REQUIRED']))
}
function stableAnswers(row:AttemptRow,questions:Question[]){
  const answers=canonicalAnswers(row.answers,questions)
  if(!answers||row.position<0||row.position>=questions.length)throw new AttemptError('NOT_FOUND')
  return answers
}
function clientDto(row:AttemptRow,questions:Question[],context:AssignmentAttemptContext,occurrence:OccurrenceDto){
  return {id:row.id,assignmentId:row.assignmentId,...(context.mode==='single'?{}:{occurrenceId:occurrence.id}),status:row.status,revision:row.revision,position:row.position,
    startedAt:row.startedAt.toISOString(),updatedAt:row.updatedAt.toISOString(),submittedAt:row.submittedAt?.toISOString()??null,
    answers:row.status==='DRAFT'?stableAnswers(row,questions):[]}
}
function psychDto(row:AttemptRow,content:{title:string;instructions:string;questions:Question[]},context:AssignmentAttemptContext,occurrence:OccurrenceDto){
  if(row.status!=='SUBMITTED'||!row.submittedAt)throw new AttemptError('NOT_FOUND')
  const answers=stableAnswers(row,content.questions)
  if(Object.keys(missingRequired(answers,content.questions)).length)throw new AttemptError('NOT_FOUND')
  return {id:row.id,assignmentId:row.assignmentId,...(context.mode==='single'?{}:{occurrenceId:occurrence.id,slotNo:occurrence.slotNo}),status:'SUBMITTED' as const,revision:row.revision,
    startedAt:row.startedAt.toISOString(),updatedAt:row.updatedAt.toISOString(),submittedAt:row.submittedAt.toISOString(),
    answers,content:{title:content.title,instructions:content.instructions,questions:content.questions}}
}
function sameSnapshot(row:AttemptRow,position:number,answers:Answer[],questions:Question[]){
  return row.position===position&&JSON.stringify(stableAnswers(row,questions))===JSON.stringify(answers)
}
export function attemptService(db:PoolClient){
  const queries=attemptQueries(db),identity=clientIdentityRepository(db)
  const results=resultQueries(db)
  async function calculate(row:AttemptRow,questions:Question[],answers:Answer[]){
    const version=await results.pinnedRules(row.versionId)
    if(!version||version.id!==row.versionId||!isDeepStrictEqual(row.answers,answers))throw new AttemptError('NOT_FOUND')
    if(version.kind==='UNSCORED'&&version.plan===null)return null
    if(version.kind!=='SCORED')throw new AttemptError('NOT_FOUND')
    try{
      return decode(scoreSubmission(version.id,version.plan,questions,answers))
    }catch(error){
      if(error instanceof ScoringError)throw new AttemptError('NOT_FOUND')
      throw error
    }
  }
  function decode(raw:unknown){
    const parsed=resultSnapshot.safeParse(raw)
    if(!parsed.success)throw new AttemptError('NOT_FOUND')
    return parsed.data
  }
  async function ownedResult(token:unknown,owner:string,cardId:string,assignmentId:string,occurrenceId?:string){
    if(!isSessionToken(token)||!await results.psychSessionActive(owner,hashSessionToken(token)))throw new AttemptError('UNAUTHENTICATED')
    const row=await results.find({owner,cardId,assignmentId,occurrenceId})
    if(!row)throw new AttemptError('NOT_FOUND')
    return row
  }
  function requireBuiltIn(context:AssignmentAttemptContext|undefined){
    if(!context||context.kind!=='BUILT_IN'||!context.versionId)throw new AttemptError('NOT_FOUND')
    return context
  }
  async function contentOf(context:AssignmentAttemptContext){
    if(!context.versionId)throw new AttemptError('NOT_FOUND')
    const raw=await queries.findPublishedVersion(context.versionId)
    const parsed=draftContentSchema.safeParse(raw)
    const content=parsed.success?publicationContent(parsed.data):null
    if(!content)throw new AttemptError('NOT_FOUND')
    return content
  }
  function occurrenceOf(context:AssignmentAttemptContext,occurrenceId:string|undefined){
    if((context.mode==='single')!==(occurrenceId===undefined))throw new AttemptError('NOT_FOUND')
    const items=seriesState(storedSchedule(context),context.today,context.occurrences,context).items
    const occurrence=occurrenceId===undefined?items.find(item=>item.slotNo===1):items.find(item=>item.id===occurrenceId)
    if(!occurrence)throw new AttemptError('NOT_FOUND')
    return occurrence
  }
  function requireCurrent(occurrence:OccurrenceDto){
    if(occurrence.status==='FINISHED')throw new AttemptError('ASSIGNMENT_FINISHED')
    if(occurrence.status==='PAUSED')throw new AttemptError('OCCURRENCE_PAUSED')
    if(occurrence.status==='NOT_YET_OPEN')throw new AttemptError('ASSIGNMENT_NOT_OPEN')
    if(occurrence.status!=='AVAILABLE'&&occurrence.status!=='AVAILABLE_EARLY')throw new AttemptError('OCCURRENCE_NOT_CURRENT')
  }
  async function clientContext(token:unknown,expected:string|undefined,membershipId:string,assignmentId:string,lock:boolean,occurrenceId?:string){
    // Lock/revalidate real account first, then exact assignment, then attempt.
    const authenticated=await identity.authorizeAssignmentAccess(token,expected)
    if('failure' in authenticated)throw new AttemptError(authenticated.failure==='UNAUTHENTICATED'?'UNAUTHENTICATED':'SESSION_CHANGED')
    const context=requireBuiltIn(await queries.findClientAssignment(authenticated.id,membershipId,assignmentId,lock))
    const occurrence=occurrenceOf(context,occurrenceId)
    if(context.mode!=='single'&&occurrence.status!=='SUBMITTED'){
      const state=seriesState(storedSchedule(context),context.today,context.occurrences,context)
      if(state.nextOccurrenceId!==occurrence.id||occurrence.status==='MISSED'||occurrence.status==='CANCELLED'||occurrence.status==='PAUSED'||occurrence.status==='FINISHED')throw new AttemptError('NOT_FOUND')
    }
    if(context.finishedAt&&occurrence.status!=='SUBMITTED')throw new AttemptError('ASSIGNMENT_FINISHED')
    if(occurrence.status!=='SUBMITTED')requireCurrent(occurrence)
    return {context,occurrence,content:await contentOf(context)}
  }
  async function existing(context:AssignmentAttemptContext,occurrence:OccurrenceDto,lock:boolean){
    const row=await queries.findAttempt(context.assignmentId,context.membershipId,occurrence.slotNo,lock)
    if(row&&row.versionId!==context.versionId)throw new AttemptError('NOT_FOUND')
    return row
  }
  return {
    async clientResult(token:unknown,expected:string|undefined,membershipId:string,assignmentId:string,occurrenceId?:string){
      const actor=await identity.authorizeAssignmentAccess(token,expected)
      if('failure' in actor)throw new AttemptError(actor.failure==='UNAUTHENTICATED'?'UNAUTHENTICATED':'SESSION_CHANGED')
      const row=await results.find({clientId:actor.id,membershipId,assignmentId,occurrenceId})
      if(!row)throw new AttemptError('NOT_FOUND')
      if(row.kind==='UNSCORED')return {status:'UNSCORED' as const}
      if(row.visibility==='AFTER_REVIEW'&&!row.released)return {status:'AWAITING_REVIEW' as const}
      if(row.visibility!=='SCORES_ONLY'&&row.visibility!=='AFTER_REVIEW')throw new AttemptError('NOT_FOUND')
      return {status:'SCORED' as const,scales:decode(row.snapshot).scales}
    },
    async psychResult(token:unknown,owner:string,cardId:string,assignmentId:string,occurrenceId?:string){
      const row=await ownedResult(token,owner,cardId,assignmentId,occurrenceId)
      if(row.kind==='UNSCORED')return {status:'UNSCORED' as const}
      return {status:'SCORED' as const,scales:decode(row.snapshot).scales,released:row.released}
    },
    async releaseResult(token:unknown,owner:string,cardId:string,assignmentId:string,occurrenceId?:string){
      if(!await assignmentQueries(db).lockOwnedAssignment(owner,cardId,assignmentId))throw new AttemptError('NOT_FOUND')
      const row=await ownedResult(token,owner,cardId,assignmentId,occurrenceId)
      if(row.kind!=='SCORED'||row.visibility!=='AFTER_REVIEW')throw new AttemptError('NOT_FOUND')
      decode(row.snapshot)
      if(!row.released)await results.release(row.attemptId,owner)
      return {released:true as const}
    },
    async get(token:unknown,expected:string|undefined,membershipId:string,assignmentId:string,occurrenceId?:string){
      const {context,occurrence,content}=await clientContext(token,expected,membershipId,assignmentId,false,occurrenceId)
      const row=await existing(context,occurrence,false)
      return {attempt:row?clientDto(row,content.questions,context,occurrence):null}
    },
    async start(token:unknown,expected:string|undefined,membershipId:string,assignmentId:string,occurrenceId?:string){
      const {context,occurrence,content}=await clientContext(token,expected,membershipId,assignmentId,true,occurrenceId)
      const row=await existing(context,occurrence,true)
      if(row)return {created:false,attempt:clientDto(row,content.questions,context,occurrence)}
      requireCurrent(occurrence)
      const inserted=await queries.insert(randomUUID(),context,occurrence.slotNo)
      if(!inserted)throw new Error('Attempt insert unavailable')
      return {created:true,attempt:clientDto(inserted,content.questions,context,occurrence)}
    },
    async save(token:unknown,expected:string|undefined,membershipId:string,assignmentId:string,input:AttemptSave,occurrenceId?:string){
      const {context,occurrence,content}=await clientContext(token,expected,membershipId,assignmentId,true,occurrenceId)
      const row=await existing(context,occurrence,true)
      if(!row)throw new AttemptError('NOT_FOUND')
      if(row.status!=='DRAFT')throw new AttemptError('ATTEMPT_CONFLICT')
      requireCurrent(occurrence)
      const answers=canonicalAnswers(input.answers,content.questions)
      if(!answers||input.position>=content.questions.length||input.position<0)throw new AttemptError('VALIDATION_ERROR')
      const same=sameSnapshot(row,input.position,answers,content.questions)
      if(input.expectedRevision!==row.revision){
        if(input.expectedRevision===row.revision-1&&same)return {attempt:clientDto(row,content.questions,context,occurrence)}
        throw new AttemptError('ATTEMPT_CONFLICT')
      }
      if(same)return {attempt:clientDto(row,content.questions,context,occurrence)}
      if(row.revision>=2147483647)throw new AttemptError('ATTEMPT_CONFLICT')
      const updated=await queries.save(row,input.expectedRevision,input.position,answers)
      if(!updated)throw new AttemptError('ATTEMPT_CONFLICT')
      return {attempt:clientDto(updated,content.questions,context,occurrence)}
    },
    async submit(token:unknown,expected:string|undefined,membershipId:string,assignmentId:string,expectedRevision:number,occurrenceId?:string){
      const {context,occurrence,content}=await clientContext(token,expected,membershipId,assignmentId,true,occurrenceId)
      const row=await existing(context,occurrence,true)
      if(!row)throw new AttemptError('NOT_FOUND')
      if(row.status==='SUBMITTED'){
        if(expectedRevision===row.revision-1)return {attempt:clientDto(row,content.questions,context,occurrence)}
        throw new AttemptError('ATTEMPT_CONFLICT')
      }
      requireCurrent(occurrence)
      if(expectedRevision!==row.revision||row.revision>=2147483647)throw new AttemptError('ATTEMPT_CONFLICT')
      const answers=stableAnswers(row,content.questions)
      const missing=missingRequired(answers,content.questions)
      if(Object.keys(missing).length)throw new AttemptError('ATTEMPT_INCOMPLETE',missing)
      const snapshot=await calculate(row,content.questions,answers)
      const submitted=await queries.submit(row,expectedRevision)
      if(!submitted)throw new AttemptError('ATTEMPT_CONFLICT')
      if(snapshot)await results.insert(submitted.id,occurrence.id,snapshot)
      if(context.mode==='afterCompletion'&&occurrence.slotNo<context.total){
        const completedOn=await queries.completedOn(submitted.id)
        if(!completedOn)throw new Error('Completion date missing')
        let next
        try{next=regularOccurrenceWindow(storedSchedule(context),occurrence.slotNo+1,completedOn)}
        catch{throw new AttemptError('VALIDATION_ERROR')}
        if(!next)throw new Error('Expected next occurrence')
        await queries.insertNextOccurrence(context.assignmentId,occurrence.slotNo+1,next)
      }
      return {attempt:clientDto(submitted,content.questions,context,occurrence)}
    },
    async getPsych(owner:string,cardId:string,assignmentId:string,occurrenceId?:string){
      const context=requireBuiltIn(await queries.findPsychAssignment(owner,cardId,assignmentId))
      const occurrence=occurrenceOf(context,occurrenceId)
      // No draft lookup, even status/revision/timestamps must remain invisible.
      const submitted=await queries.findSubmitted(assignmentId,context.membershipId,occurrence.slotNo,owner,cardId)
      if(!submitted)return {attempt:null}
      if(submitted.versionId!==context.versionId)throw new AttemptError('NOT_FOUND')
      const content=await contentOf(context)
      return {attempt:psychDto(submitted,content,context,occurrence)}
    },
  }
}
export type AttemptService=ReturnType<typeof attemptService>
export function withAttemptTransaction<T>(pool:Pool,work:(service:AttemptService)=>Promise<T>):Promise<T>{
  return runAttemptTransaction(pool,db=>work(attemptService(db))).catch(error=>{
    // A write crossing the DB's nominal-date boundary rolls back before this mapping.
    if(error&&typeof error==='object'&&'code' in error&&error.code==='23514'&&'message' in error&&
      (error.message==='Occurrence no longer current'||error.message==='Attempt requires current open assigned occurrence')){
      throw new AttemptError('OCCURRENCE_NOT_CURRENT')
    }
    throw error
  })
}
