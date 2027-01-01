import {bundleService} from './bundle.service.js'
import {catalogQueries} from '../external-test-catalog/catalog.repository.js'
import {lockExternalUrl,externalUrlBlocked} from '../external-test-catalog/url-block.js'
import {continuationService} from './continuation.service.js'
import {continuationQueries} from './continuation.repository.js'
import {AssignmentError} from './assignment.errors.js'
import {authorizePsychSession} from '../auth/psych-lock.service.js'
import {randomUUID} from 'node:crypto'
import type {Pool,PoolClient} from 'pg'
import {clientIdentityRepository} from '../client-identity/client-identity.repository.js'
import {externalHttpsUrl,draftContentSchema,publicationContent} from '../test-templates/test-template.schemas.js'
import {assignmentQueries,runAssignmentTransaction,type AssignmentRow,type Availability} from './assignment.repository.js'
import type {AssignmentInput,AssignmentCreateInput,AssignmentPage,OccurrenceDecisionInput} from './assignment.schemas.js'
import {storedSchedule} from '../therapy-domain/series-row.js'
import {seriesState,decisionDto} from '../therapy-domain/series-state.js'
import {openingWindow} from '../therapy-domain/series-schedule.js'
import {clientSchedule,clientSeriesProjection,currentClientOccurrence,visibleOccurrence,type ClientSchedule} from './client-assignment.projection.js'

type Schedule=AssignmentInput['schedule']&{opensOn:string;availability:Availability|'COMPLETED'|'ENDED_WITH_MISSES'|'PAUSED'|'FINISHED';finishedAt?:string;completed?:number;cancelled?:number;nextOccurrenceId?:string|null;nextPlannedDate?:string|null;nextOpensOn?:string|null}
type BuiltInSource={kind:'BUILT_IN';title:string;versionId:string;versionNumber:number;resultVisibility:'FULL'|'AFTER_REVIEW'|'SCORES_ONLY'}
type CompletedMetadata={templateKind?:'SCORED'|'UNSCORED';continuationUsed?:boolean}
type ExternalSource={kind:'EXTERNAL';title:string;sourceNote:string;methodVersionId?:string;externalCompleted?:boolean;catalogVersionId?:string}&({url:string;linkStatus?:never}|{url?:never;linkStatus:'BLOCKED'})
export type PsychAssignment={id:string;cardId:string;protocolVersionId:string;stageId:string;createdAt:string;schedule:Schedule;source:(BuiltInSource&CompletedMetadata)|ExternalSource}
export type ClientAssignment={id:string;createdAt:string;schedule:ClientSchedule;source:Omit<BuiltInSource,'resultVisibility'>|Pick<ExternalSource,'kind'|'title'|'methodVersionId'|'externalCompleted'>}

export {AssignmentError} from './assignment.errors.js'
export function assignmentState(r:AssignmentRow){return seriesState(storedSchedule(r),r.today,r.occurrences,r)}
function schedule(r:AssignmentRow):Schedule{
  if(r.mode==='single')return {mode:'single',total:1,firstDate:r.firstDate,timeZone:r.timeZone,earlyOpeningDays:r.earlyOpeningDays,opensOn:r.opensOn,availability:r.finishedAt?'FINISHED':r.availability,...(r.finishedAt?{finishedAt:new Date(r.finishedAt).toISOString()}:{})}
  const summary=assignmentState(r),next=summary.items.find(o=>o.id===summary.nextOccurrenceId)
  const common={total:r.total,firstDate:r.firstDate,timeZone:r.timeZone,earlyOpeningDays:r.earlyOpeningDays,intervalDays:r.intervalDays!,
    opensOn:r.opensOn,availability:r.finishedAt?'FINISHED' as const:next?next.status as Availability|'PAUSED':summary.completed===r.total?'COMPLETED' as const:'ENDED_WITH_MISSES' as const,
    ...(summary.finishedAt?{finishedAt:summary.finishedAt}:{}),completed:summary.completed,cancelled:summary.cancelled,nextOccurrenceId:summary.nextOccurrenceId,nextPlannedDate:next?.plannedDate??null,nextOpensOn:next?.opensOn??null}
  return r.mode==='calendar'?{...common,mode:'calendar',missedPolicy:r.missedPolicy??'continue'}:{...common,mode:'afterCompletion'}
}
export function psychDto(r:AssignmentRow):PsychAssignment{
  const source:PsychAssignment['source']=r.kind==='BUILT_IN'
    ?{kind:'BUILT_IN',versionId:r.versionId!,versionNumber:r.versionNumber!,title:r.versionTitle!,resultVisibility:r.resultVisibility!}
    :{kind:'EXTERNAL',title:r.externalTitle!,...(r.externalBlocked?{linkStatus:'BLOCKED' as const}:{url:r.externalUrl!}),sourceNote:r.externalSourceNote!,...(r.externalCatalogVersionId?{catalogVersionId:r.externalCatalogVersionId}:{}),...(r.externalMethodVersionId?{methodVersionId:r.externalMethodVersionId,externalCompleted:r.externalCompleted}:{})}
  return {id:r.id,cardId:r.cardId,protocolVersionId:r.protocolVersionId,stageId:r.stageId,createdAt:new Date(r.createdAt).toISOString(),schedule:schedule(r),source}
}
function clientDto(r:AssignmentRow):ClientAssignment{
  const source:ClientAssignment['source']=r.kind==='BUILT_IN'
    ?{kind:'BUILT_IN',versionId:r.versionId!,versionNumber:r.versionNumber!,title:r.versionTitle!}
    :{kind:'EXTERNAL',title:r.externalTitle!,...(r.externalMethodVersionId?{methodVersionId:r.externalMethodVersionId,externalCompleted:r.externalCompleted}:{})}
  return {id:r.id,createdAt:new Date(r.createdAt).toISOString(),schedule:clientSchedule(r),source}
}
function matches(row:AssignmentRow,input:AssignmentCreateInput){
  const s=input.schedule
  if(row.firstDate!==s.firstDate||row.timeZone!==s.timeZone||row.earlyOpeningDays!==s.earlyOpeningDays||row.kind!==input.source.kind||row.mode!==s.mode||row.total!==s.total||row.intervalDays!==(s.mode==='single'?null:s.intervalDays)||row.missedPolicy!==(s.mode==='calendar'?s.missedPolicy:null))return false
  const src=input.source
  return src.kind==='BUILT_IN'?row.versionId===src.versionId&&row.resultVisibility===src.resultVisibility
    :row.externalMethodVersionId===(src.methodVersionId??null)&&('catalogVersionId' in src?row.externalCatalogVersionId===src.catalogVersionId
      :!row.externalCatalogVersionId&&row.externalTitle===src.title&&row.externalUrl===src.url&&row.externalSourceNote===src.sourceNote)
}
/** Assignment application use cases. SQL operations and client identity checks share the same transaction. */
export function assignmentService(db:PoolClient){
  const queries=assignmentQueries(db)
  const identity=clientIdentityRepository(db)
  async function requireOwnedLinkedCard(owner:string,cardId:string,lock=false){
    const card=await queries.findOwnedLinkedCard(owner,cardId,lock)
    if(!card)throw new AssignmentError('NOT_FOUND')
    return card
  }
  async function requireClientMembership(token:unknown,expected:string|undefined,membershipId:string){
    const authenticated=await identity.authorizeAssignmentAccess(token,expected)
    if('failure' in authenticated)throw new AssignmentError(authenticated.failure==='UNAUTHENTICATED'?'UNAUTHENTICATED':'SESSION_CHANGED')
    const membership=await queries.findClientMembership(authenticated.id,membershipId)
    if(!membership)throw new AssignmentError('NOT_FOUND')
    return {cardId:membership.card_id,clientId:authenticated.id}
  }
  async function validate(owner:string,input:AssignmentInput){
      const {schedule:s,source:src}=input
      if(!await queries.hasTimeZone(s.timeZone))throw new AssignmentError('VALIDATION_ERROR')
      if(src.kind==='BUILT_IN'){
        const kind=await queries.accessibleVersionKind(owner,src.versionId)
        if(!kind)throw new AssignmentError('NOT_FOUND')
        if((kind==='SCORED'&&src.resultVisibility==='FULL')||(kind==='UNSCORED'&&src.resultVisibility==='SCORES_ONLY'))
          throw new AssignmentError('VALIDATION_ERROR')
      }else{
        if(!externalHttpsUrl(src.url))throw new AssignmentError('VALIDATION_ERROR')
        await lockExternalUrl(db,src.url)
        if(await externalUrlBlocked(db,src.url))throw new AssignmentError('EXTERNAL_URL_BLOCKED')
        if(src.methodVersionId&&!await queries.accessibleExternalMethod(owner,src.methodVersionId))throw new AssignmentError('NOT_FOUND')
      }
  }
  async function psychItems(owner:string,cardId:string,rows:AssignmentRow[]){
    const items=rows.map(psychDto)
    const completed=items.filter(item=>item.schedule.mode!=='single'&&item.schedule.availability==='COMPLETED')
    const metadata=await continuationQueries(db).info(owner,cardId,completed.map(item=>item.id))
    for(const item of completed){
      const info=metadata.find(value=>value.id===item.id)
      if(info&&item.source.kind==='BUILT_IN'){
        item.source.templateKind=info.templateKind
        item.source.continuationUsed=info.continuationUsed
      }
    }
    return items
  }
  async function create(owner:string,cardId:string,input:AssignmentCreateInput){
      // Lock owned card before replay checks/insert; no new transaction or release.
      const card=await requireOwnedLinkedCard(owner,cardId,true)
      const existing=await queries.findByRequest(owner,cardId,input.clientRequestId)
      if(existing){
        const original=existing.mode==='single'?existing.total:
          (await continuationQueries(db).info(owner,cardId,[existing.id]))[0]?.originalTotal
        if(!original||!matches({...existing,total:original},input))throw new AssignmentError('ASSIGNMENT_CONFLICT')
        return {created:false,assignment:(await psychItems(owner,cardId,[existing]))[0],
          ...(original!==existing.total?{originalTotal:original}:{})}
      }
      let snapshot:AssignmentInput,catalogVersionId:string|null=null
      if(input.source.kind==='EXTERNAL'&&'catalogVersionId' in input.source){
        catalogVersionId=input.source.catalogVersionId
        const version=await catalogQueries(db).activeVersion(catalogVersionId,true)
        if(!version)throw new AssignmentError('CATALOG_CONFLICT')
        snapshot={...input,source:{kind:'EXTERNAL',title:version.title,url:version.url,sourceNote:version.sourceNote,methodVersionId:input.source.methodVersionId}}
      }else snapshot=input as AssignmentInput
      await validate(owner,snapshot)
      const row=await queries.insert(randomUUID(),owner,cardId,card,snapshot,catalogVersionId)
      if(!row)throw new Error('Inserted assignment is unavailable')
      return {created:true,assignment:psychDto(row)}
    }
  return {
    ...continuationService(db,validate),
    ...bundleService(db,create),
    validate,
    authorizePsych:(token:unknown,owner:string)=>authorizePsychSession(db,token,owner),
    create,
    async listPsych(owner:string,cardId:string,page:AssignmentPage){
      await requireOwnedLinkedCard(owner,cardId)
      const result=await queries.listOwned(owner,cardId,page)
      return {...result,items:await psychItems(owner,cardId,result.items)}
    },
    async listClient(token:unknown,expected:string|undefined,membershipId:string,page:AssignmentPage){
      const {cardId,clientId}=await requireClientMembership(token,expected,membershipId)
      const result=await queries.listMembership(cardId,membershipId,clientId,page)
      return {...result,items:result.items.map(clientDto)}
    },
    async decideOccurrence(owner:string,cardId:string,assignmentId:string,occurrenceId:string,input:OccurrenceDecisionInput){
      // Same card then assignment locks as transition/attempt paths; no reverse account lock.
      await requireOwnedLinkedCard(owner,cardId,true)
      if(!await queries.lockOwnedAssignment(owner,cardId,assignmentId))throw new AssignmentError('NOT_FOUND')
      const row=await queries.findOwnedAssignment(owner,cardId,assignmentId)
      if(!row||row.mode!=='calendar'||row.kind!=='BUILT_IN')throw new AssignmentError('NOT_FOUND')
      if(row.finishedAt)throw new AssignmentError('ASSIGNMENT_FINISHED')
      const summary=assignmentState(row),occurrence=summary.items.find(item=>item.id===occurrenceId)
      if(!occurrence)throw new AssignmentError('NOT_FOUND')
      const replay=await queries.findDecisionByRequest(assignmentId,owner,input.clientRequestId)
      if(replay){
        if(replay.occurrenceId!==occurrenceId||replay.revision!==input.expectedRevision+1||replay.kind!==input.kind||
          (input.kind==='TRANSFER'&&replay.plannedDate!==input.plannedDate))throw new AssignmentError('OCCURRENCE_DECISION_CONFLICT')
        return {created:false,decision:decisionDto(replay),series:summary}
      }
      if(!occurrence.canCancel||occurrence.decisionRevision!==input.expectedRevision)throw new AssignmentError('OCCURRENCE_DECISION_CONFLICT')
      let plannedDate:string|null=null,opensOn:string|null=null,boundaryOccurrenceId:string|null=null,deadlineDate:string|null=null
      if(input.kind==='TRANSFER'){
        const window=occurrence.transferWindow,next=summary.items.find(item=>item.id===summary.nextOccurrenceId)
        if(!window||!next||input.plannedDate<window.earliestDate||input.plannedDate>window.latestDate)
          throw new AssignmentError('OCCURRENCE_TRANSFER_INVALID')
        try{const dates=openingWindow(input.plannedDate,row.earlyOpeningDays);plannedDate=dates.plannedDate;opensOn=dates.opensOn}
        catch{throw new AssignmentError('OCCURRENCE_TRANSFER_INVALID')}
        boundaryOccurrenceId=next.id;deadlineDate=next.nominalPlannedDate
      }
      const decision=await queries.insertDecision({id:randomUUID(),assignmentId,occurrenceId,owner,input,
        previousPlannedDate:occurrence.plannedDate,previousOpensOn:occurrence.opensOn,plannedDate,opensOn,boundaryOccurrenceId,deadlineDate})
      const refreshed=await queries.findOwnedAssignment(owner,cardId,assignmentId)
      if(!decision||!refreshed)throw new Error('Decision write unavailable')
      return {created:true,decision:decisionDto(decision),series:assignmentState(refreshed)}
    },
    async listPsychOccurrences(owner:string,cardId:string,assignmentId:string){
      await requireOwnedLinkedCard(owner,cardId)
      const row=await queries.findOwnedAssignment(owner,cardId,assignmentId)
      if(!row||row.mode==='single'||row.kind!=='BUILT_IN')throw new AssignmentError('NOT_FOUND')
      return assignmentState(row)
    },
    async listClientOccurrences(token:unknown,expected:string|undefined,membershipId:string,assignmentId:string){
      const {cardId,clientId}=await requireClientMembership(token,expected,membershipId)
      const row=await queries.findMembershipAssignment(cardId,membershipId,clientId,assignmentId)
      if(!row||row.mode==='single'||row.kind!=='BUILT_IN')throw new AssignmentError('NOT_FOUND')
      return clientSeriesProjection(assignmentState(row))
    },
    async getOccurrenceContent(token:unknown,expected:string|undefined,membershipId:string,assignmentId:string,occurrenceId:string){
      const {cardId,clientId}=await requireClientMembership(token,expected,membershipId)
      const row=await queries.findMembershipAssignment(cardId,membershipId,clientId,assignmentId)
      if(!row||row.mode==='single'||row.kind!=='BUILT_IN'||!row.versionId)throw new AssignmentError('NOT_FOUND')
      const occurrence=currentClientOccurrence(assignmentState(row))
      if(!occurrence||occurrence.id!==occurrenceId)throw new AssignmentError('NOT_FOUND')
      if(occurrence.status==='NOT_YET_OPEN')throw new AssignmentError('ASSIGNMENT_NOT_OPEN')
      const version=await queries.findPublishedContent(row.versionId)
      const parsed=draftContentSchema.safeParse(version),content=parsed.success?publicationContent(parsed.data):null
      if(!content)throw new AssignmentError('NOT_FOUND')
      return {...visibleOccurrence(occurrence)!,content:{kind:'BUILT_IN' as const,title:content.title,instructions:content.instructions,questions:content.questions}}
    },
    async getClient(token:unknown,expected:string|undefined,membershipId:string,assignmentId:string){
      const {cardId,clientId}=await requireClientMembership(token,expected,membershipId)
      const row=await queries.findMembershipAssignment(cardId,membershipId,clientId,assignmentId)
      if(!row||row.mode!=='single')throw new AssignmentError('NOT_FOUND')
      if(row.finishedAt)throw new AssignmentError('ASSIGNMENT_FINISHED')
      // Repository provides authoritative DB civil-date status; use case owns content access policy.
      if(row.availability==='NOT_YET_OPEN')throw new AssignmentError('ASSIGNMENT_NOT_OPEN')
      if(row.kind==='EXTERNAL'){
        if(row.externalBlocked)return {...clientDto(row),content:{kind:'EXTERNAL' as const,title:row.externalTitle!,linkStatus:'BLOCKED' as const}}
        const url=row.externalUrl===null?null:externalHttpsUrl(row.externalUrl)
        if(!url)throw new AssignmentError('NOT_FOUND')
        return {...clientDto(row),content:{kind:'EXTERNAL' as const,title:row.externalTitle!,url}}
      }
      const version=row.versionId===null?undefined:await queries.findPublishedContent(row.versionId)
      const parsed=draftContentSchema.safeParse(version)
      const content=parsed.success?publicationContent(parsed.data):null
      // A malformed privileged SQL import must never leak extra question keys.
      if(!content)throw new AssignmentError('NOT_FOUND')
      return {...clientDto(row),content:{kind:'BUILT_IN' as const,title:content.title,instructions:content.instructions,questions:content.questions}}
    },
  }
}
export type AssignmentService=ReturnType<typeof assignmentService>
export function withAssignmentTransaction<T>(pool:Pool,work:(service:AssignmentService)=>Promise<T>):Promise<T>{
  return runAssignmentTransaction(pool,db=>work(assignmentService(db))).catch(error=>{
    if(error&&typeof error==='object'&&'code' in error&&error.code==='23514'&&'message' in error){
      if(error.message==='Continuation unavailable')throw new AssignmentError('ASSIGNMENT_CONFLICT')
      if(error.message==='Unsafe transfer window')throw new AssignmentError('OCCURRENCE_TRANSFER_INVALID')
      if(error.message==='Occurrence decision revision conflict'||error.message==='Occurrence is not an unresolved miss'||error.message==='Completed occurrence cannot be resolved')throw new AssignmentError('OCCURRENCE_DECISION_CONFLICT')
    }
    throw error
  })
}
