import {ApiError} from '../../../shared/api/http.ts'
import {getSession} from '../../../entities/session/index.ts'
import {readPsychologistHome} from '../../../entities/psychologist-home/index.ts'
async function verify(actorId:string,signal:AbortSignal){
 const session=await getSession(signal);signal.throwIfAborted()
 if(!session||session.id!==actorId)throw new ApiError(401,'SESSION_CHANGED')
}
export async function loadVerifiedHome(actorId:string,signal:AbortSignal){
 await verify(actorId,signal)
 const data=await readPsychologistHome(actorId,signal)
 await verify(actorId,signal)
 signal.throwIfAborted()
 return data
}