import {ApiError} from '../../../shared/api/http.ts'
import {getSession} from '../../../entities/session/index.ts'
import {readDashboardAssignments,readDashboardAnalytics} from '../../../entities/psychologist-home/index.ts'
async function verify(actorId:string,signal:AbortSignal){
 const session=await getSession(signal);signal.throwIfAborted()
 if(!session||session.id!==actorId)throw new ApiError(401,'SESSION_CHANGED')
}
async function loadVerified<T>(actorId:string,signal:AbortSignal,read:()=>Promise<T>){
 await verify(actorId,signal)
 const data=await read()
 await verify(actorId,signal);signal.throwIfAborted()
 return data
}
export function loadVerifiedDashboardAssignments(actorId:string,page:number,signal:AbortSignal){
 return loadVerified(actorId,signal,()=>readDashboardAssignments(actorId,page,signal))
}
export function loadVerifiedDashboardAnalytics(actorId:string,_page:number,signal:AbortSignal){
 return loadVerified(actorId,signal,()=>readDashboardAnalytics(actorId,signal))
}