import {
  readAttemptResult, releaseAttemptResult, type ClientResultScope, type PsychResultScope,
} from '../../../entities/client-attempt/index.ts'
import {getSession} from '../../../entities/session/index.ts'
import {getClientSession} from '../../../entities/client-session/index.ts'
import type {ResultVisibility} from '../../../entities/assignment/index.ts'
import {ApiError,ProtocolError} from '../../../shared/api/http.ts'

export type ResultScope = ClientResultScope | (PsychResultScope & {visibility:ResultVisibility})

async function verifyActor(scope:ResultScope, signal:AbortSignal){
  signal.throwIfAborted()
  const session = scope.role==='CLIENT' ? await getClientSession(signal) : await getSession(signal)
  signal.throwIfAborted()
  if(session && 'client' in session && scope.role==='CLIENT' && session.client.id===scope.actorId &&
    session.memberships.some(m=>m.id===scope.membershipId))return
  if(session && 'id' in session && scope.role==='PSYCHOLOGIST' && session.id===scope.actorId)return
  throw new ApiError(401,'SESSION_CHANGED')
}

// Neither query nor mutation caches may retain private scores.
export async function loadVerifiedResult(scope:ResultScope, signal:AbortSignal, release=false){
  signal.throwIfAborted()
  if(release){
    if(scope.role!=='PSYCHOLOGIST'||scope.visibility!=='AFTER_REVIEW')throw new ProtocolError()
    await verifyActor(scope,signal)
    signal.throwIfAborted()
    await releaseAttemptResult(scope,signal)
    signal.throwIfAborted()
  }
  const result = await readAttemptResult(scope,signal)
  if(scope.role==='PSYCHOLOGIST'){
    if(result.status==='SCORED' && (scope.visibility==='FULL'||!('released' in result)||
      result.released && scope.visibility!=='AFTER_REVIEW'))throw new ProtocolError()
    if(result.status==='UNSCORED' && scope.visibility==='SCORES_ONLY')throw new ProtocolError()
    if(release && (!('released' in result)||!result.released))throw new ProtocolError()
  }
  await verifyActor(scope,signal)
  signal.throwIfAborted()
  return result
}
