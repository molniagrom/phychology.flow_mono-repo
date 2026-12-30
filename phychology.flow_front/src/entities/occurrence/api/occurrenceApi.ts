import {z} from 'zod'
import {ProtocolError,request} from '../../../shared/api/http.ts'
import {decode} from '../../../shared/api/validation.ts'
import {clientOccurrenceRead} from '../../client-session/index.ts'
import {occurrenceListSchema,occurrenceDetailSchema} from '../model/schemas.ts'
const uuid=z.uuid()
export async function getClientOccurrences(actorId:string,membershipId:string,assignmentId:string,signal?:AbortSignal){
 return decode(occurrenceListSchema,await clientOccurrenceRead(actorId,membershipId,assignmentId,undefined,signal))
}
export async function getClientOccurrence(actorId:string,membershipId:string,assignmentId:string,occurrenceId:string,signal?:AbortSignal){
 const value=decode(z.strictObject({occurrence:occurrenceDetailSchema}),await clientOccurrenceRead(actorId,membershipId,assignmentId,occurrenceId,signal)).occurrence
 if(value.id!==occurrenceId)throw new ProtocolError()
 return value
}
export async function getPsychOccurrences(actorId:string,cardId:string,assignmentId:string,signal?:AbortSignal){
 return decode(occurrenceListSchema,await request('/psychologist/client-cards/'+uuid.parse(cardId)+'/assignments/'+uuid.parse(assignmentId)+'/occurrences',{headers:{'X-Expected-Psychologist-Id':uuid.parse(actorId)},signal,redirect:'error',referrerPolicy:'no-referrer'}))
}
