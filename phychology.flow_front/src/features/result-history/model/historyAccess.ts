import {readResultHistory,type ResultHistoryScope} from '../../../entities/result-history/index.ts'
import {getSession} from '../../../entities/session/index.ts'
import {getClientSession} from '../../../entities/client-session/index.ts'
import {ApiError} from '../../../shared/api/http.ts'
export async function loadVerifiedHistory(scope:ResultHistoryScope,page:number,signal:AbortSignal){
 signal.throwIfAborted()
 const result=await readResultHistory(scope,page,signal)
 signal.throwIfAborted()
 if(scope.role==='CLIENT'){
  const session=await getClientSession(signal)
  signal.throwIfAborted()
  if(!session||session.client.id!==scope.actorId||!session.memberships.some(m=>m.id===scope.membershipId))throw new ApiError(401,'SESSION_CHANGED')
 }else{
  const session=await getSession(signal)
  signal.throwIfAborted()
  if(!session||session.id!==scope.actorId)throw new ApiError(401,'SESSION_CHANGED')
 }
 return result
}