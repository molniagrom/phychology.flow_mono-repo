import {randomUUID,createHash} from 'node:crypto'
import {isDeepStrictEqual} from 'node:util'
import type {Pool,PoolClient} from 'pg'
import {resultQueries} from '../test-attempts/result.repository.js'
import {clientIdentityRepository} from '../client-identity/client-identity.repository.js'
import {isSessionToken,hashSessionToken} from '../auth/session.js'
import {runAttemptTransaction} from '../test-attempts/attempt.repository.js'
import type {AssignmentPage} from '../test-assignments/assignment.schemas.js'
import {externalQueries,type Actor,type MethodRow} from './external.repository.js'
import {canonicalValues,methodFields,type MethodCreate,type MethodAppend,type ResultCreate,type ResultCorrect} from './external.schemas.js'
export class ExternalError extends Error{
  constructor(public readonly code:'NOT_FOUND'|'UNAUTHENTICATED'|'SESSION_CHANGED'|'VALIDATION_ERROR'|'VERSION_CONFLICT'|'ASSIGNMENT_NOT_OPEN'|'ASSIGNMENT_FINISHED'|'EXTERNAL_RESULT_CONFLICT'){super(code)}
}
function methodDto(row:MethodRow){
  const parsed=methodFields.safeParse(row.fields)
  if(!parsed.success)throw new ExternalError('NOT_FOUND')
  return {...row,fields:parsed.data}
}
function methodIdentity(owner:string,requestId:string){
  const bytes=createHash('sha256').update('external-method-create-v1\0').update(owner).update('\0').update(requestId).digest().subarray(0,16)
  bytes[6]=(bytes[6]&0x0f)|0x80;bytes[8]=(bytes[8]&0x3f)|0x80
  const hex=bytes.toString('hex')
  return hex.slice(0,8)+'-'+hex.slice(8,12)+'-'+hex.slice(12,16)+'-'+hex.slice(16,20)+'-'+hex.slice(20)
}
export function externalService(db:PoolClient){
  const queries=externalQueries(db),identity=clientIdentityRepository(db),sessions=resultQueries(db)
  async function psych(token:unknown,owner:string):Promise<Actor>{
    if(!isSessionToken(token)||!await sessions.psychSessionActive(owner,hashSessionToken(token)))throw new ExternalError('UNAUTHENTICATED')
    return {role:'PSYCHOLOGIST',id:owner}
  }
  async function client(token:unknown,expected:string|undefined):Promise<Actor>{
    const actor=await identity.authorizeAssignmentAccess(token,expected)
    if('failure' in actor)throw new ExternalError(actor.failure==='UNAUTHENTICATED'?'UNAUTHENTICATED':'SESSION_CHANGED')
    return {role:'CLIENT',id:actor.id}
  }
  async function method(owner:string,id:string){
    const row=await queries.method(owner,id)
    if(!row)throw new ExternalError('NOT_FOUND')
    return methodDto(row)
  }
  async function insertVersion(owner:string,methodId:string,versionNumber:number,input:Pick<MethodCreate,'title'|'fields'>){
    const id=randomUUID()
    await queries.insertVersion(id,methodId,versionNumber,input.title,input.fields.map(f=>({...f,id:randomUUID()})))
    return method(owner,id)
  }
  async function context(actor:Actor,scopeId:string,assignmentId:string,lock:boolean){
    const data=await queries.context(actor,scopeId,assignmentId,lock)
    if(!data)throw new ExternalError('NOT_FOUND')
    const definition=await method(data.ownerId,data.methodVersionId)
    const row=await queries.result(data)
    if(!row&&data.finishedAt)throw new ExternalError('ASSIGNMENT_FINISHED')
    if(!row&&data.today<data.opensOn)throw new ExternalError('ASSIGNMENT_NOT_OPEN')
    return {data,definition,row}
  }
  type Row=NonNullable<Awaited<ReturnType<typeof queries.result>>>
  type Definition=Awaited<ReturnType<typeof method>>
  function saved(definition:Definition,raw:unknown){
    const parsed=canonicalValues(definition.fields,raw)
    if(!parsed)throw new ExternalError('NOT_FOUND')
    return parsed
  }
  function dto(row:Row,definition:Definition){
    const values=saved(definition,row.values)
    return {recordId:row.recordId,revision:row.revision,date:row.date,enteredAt:row.enteredAt.toISOString(),authorRole:row.authorRole,
      method:row.method,values:values.map((v,index)=>({...v,label:definition.fields[index].label})),protocol:row.protocol,stage:row.stage}
  }
  const editable=(actor:Actor,row:Row)=>actor.role==='PSYCHOLOGIST'||(row.authorRole==='CLIENT'&&row.authorId===actor.id)
  async function getResult(actor:Actor,scopeId:string,assignmentId:string){
    const {definition,row}=await context(actor,scopeId,assignmentId,false)
    return {method:definition,record:row?dto(row,definition):null,canEdit:!!row&&editable(actor,row)}
  }
  async function createResult(actor:Actor,scopeId:string,assignmentId:string,input:ResultCreate){
    const {data,definition,row}=await context(actor,scopeId,assignmentId,true)
    if(row&&(row.authorRole!==actor.role||row.authorId!==actor.id||row.requestId!==input.clientRequestId||row.date!==input.date))throw new ExternalError('EXTERNAL_RESULT_CONFLICT')
    const values=canonicalValues(definition.fields,input.values)
    if(!values)throw new ExternalError(row?'EXTERNAL_RESULT_CONFLICT':'VALIDATION_ERROR')
    if(row){
      if(!isDeepStrictEqual(saved(definition,row.initialValues),values))throw new ExternalError('EXTERNAL_RESULT_CONFLICT')
      return {created:false,record:dto(row,definition)}
    }
    if(input.date<data.opensOn||input.date>data.today)throw new ExternalError('VALIDATION_ERROR')
    await queries.insertResult(randomUUID(),data,actor,input,values)
    const inserted=await queries.result(data)
    if(!inserted)throw new Error('External result insert unavailable')
    return {created:true,record:dto(inserted,definition)}
  }
  async function correctResult(actor:Actor,scopeId:string,assignmentId:string,input:ResultCorrect){
    const {data,definition,row}=await context(actor,scopeId,assignmentId,true)
    if(!row||!editable(actor,row))throw new ExternalError('NOT_FOUND')
    const values=canonicalValues(definition.fields,input.values)
    if(!values)throw new ExternalError('VALIDATION_ERROR')
    const replay=await queries.correction(row.recordId,input.clientRequestId)
    if(replay){
      if(replay.actorRole!==actor.role||replay.actorId!==actor.id||replay.revision!==input.expectedRevision+1||!isDeepStrictEqual(saved(definition,replay.values),values))
        throw new ExternalError('EXTERNAL_RESULT_CONFLICT')
      return {record:dto(row,definition)}
    }
    if(row.revision!==input.expectedRevision||row.requestId===input.clientRequestId)throw new ExternalError('EXTERNAL_RESULT_CONFLICT')
    await queries.insertCorrection(row.recordId,actor,input,saved(definition,row.values),values)
    const updated=await queries.result(data)
    if(!updated)throw new Error('External correction unavailable')
    return {record:dto(updated,definition)}
  }
  return {
    async listMethods(token:unknown,owner:string,page:AssignmentPage){await psych(token,owner);const rows=await queries.listMethods(owner,page);return {...rows,items:rows.items.map(methodDto)}},
    async getMethod(token:unknown,owner:string,id:string){await psych(token,owner);return {method:await method(owner,id)}},
    async createMethod(token:unknown,owner:string,input:MethodCreate){
      await psych(token,owner)
      const methodId=methodIdentity(owner,input.clientRequestId)
      if(await queries.createMethod(owner,methodId))return {created:true,method:await insertVersion(owner,methodId,1,input)}
      const original=await queries.firstMethod(owner,methodId)
      if(!original)throw new ExternalError('VERSION_CONFLICT')
      const first=methodDto(original)
      if(first.title!==input.title||!isDeepStrictEqual(first.fields.map(({id,...field})=>field),input.fields))throw new ExternalError('VERSION_CONFLICT')
      return {created:false,method:first}
    },
    async appendMethod(token:unknown,owner:string,methodId:string,input:MethodAppend){
      await psych(token,owner);const latest=await queries.lockMethod(owner,methodId)
      if(!latest)throw new ExternalError('NOT_FOUND')
      if(latest.versionId!==input.expectedVersionId||latest.versionNumber>=2147483647)throw new ExternalError('VERSION_CONFLICT')
      return {method:await insertVersion(owner,methodId,latest.versionNumber+1,input)}
    },
    async getPsych(token:unknown,owner:string,cardId:string,id:string){return getResult(await psych(token,owner),cardId,id)},
    async createPsych(token:unknown,owner:string,cardId:string,id:string,input:ResultCreate){return createResult(await psych(token,owner),cardId,id,input)},
    async correctPsych(token:unknown,owner:string,cardId:string,id:string,input:ResultCorrect){return correctResult(await psych(token,owner),cardId,id,input)},
    async getClient(token:unknown,expected:string|undefined,membershipId:string,id:string){return getResult(await client(token,expected),membershipId,id)},
    async createClient(token:unknown,expected:string|undefined,membershipId:string,id:string,input:ResultCreate){return createResult(await client(token,expected),membershipId,id,input)},
    async correctClient(token:unknown,expected:string|undefined,membershipId:string,id:string,input:ResultCorrect){return correctResult(await client(token,expected),membershipId,id,input)}
  }
}
export type ExternalService=ReturnType<typeof externalService>
export function withExternalTransaction<T>(pool:Pool,work:(service:ExternalService)=>Promise<T>):Promise<T>{
  return runAttemptTransaction(pool,db=>work(externalService(db)))
}