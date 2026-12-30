import {z} from 'zod'
import {request} from '../../../shared/api/http.ts'
import {decode} from '../../../shared/api/validation.ts'
import {clientAttemptTransport} from '../../client-session/index.ts'
import {clientResultSchema,psychResultSchema,releaseSchema} from '../model/result.ts'

type Scope = {actorId:string; assignmentId:string; occurrenceId?:string}
export type ClientResultScope = Scope & {role:'CLIENT'; membershipId:string}
export type PsychResultScope = Scope & {role:'PSYCHOLOGIST'; cardId:string}

const uuid = z.uuid()
function psychResultRequest({actorId,cardId,assignmentId,occurrenceId}:PsychResultScope, signal:AbortSignal, release:boolean){
  const occurrence = occurrenceId===undefined?'':'/occurrences/'+uuid.parse(occurrenceId)
  const path = '/psychologist/client-cards/'+uuid.parse(cardId)+'/assignments/'+uuid.parse(assignmentId)+occurrence+'/attempt/result'
  return request(path+(release?'/release':''), {
    headers:{'X-Expected-Psychologist-Id':uuid.parse(actorId)},signal,redirect:'error',referrerPolicy:'no-referrer',
    ...(release?{method:'POST',body:'{}'}:{method:'GET'}),
  })
}

export async function readAttemptResult(scope:ClientResultScope|PsychResultScope, signal:AbortSignal){
  if(scope.role==='CLIENT'){
    const raw = await clientAttemptTransport(scope.actorId,scope.membershipId,scope.assignmentId,'result',undefined,signal,scope.occurrenceId)
    return decode(clientResultSchema,raw)
  }
  return decode(psychResultSchema,await psychResultRequest(scope,signal,false))
}

export async function releaseAttemptResult(scope:PsychResultScope, signal:AbortSignal){
  return decode(releaseSchema,await psychResultRequest(scope,signal,true))
}
