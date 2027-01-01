import {z} from 'zod'
import {ProtocolError,request} from '../../../shared/api/http.ts'
import {decode} from '../../../shared/api/validation.ts'
import {clientOccurrenceRead} from '../../client-session/index.ts'
import {clientOccurrenceListSchema,occurrenceDetailSchema,psychOccurrenceListSchema,occurrenceDecisionInputSchema,decisionSchema,type OccurrenceDecisionInput} from '../model/schemas.ts'
const uuid=z.uuid()
const psychPath=(cardId:string,assignmentId:string)=>'/psychologist/client-cards/'+uuid.parse(cardId)+'/assignments/'+uuid.parse(assignmentId)+'/occurrences'
const psychHeader=(actorId:string)=>({'X-Expected-Psychologist-Id':uuid.parse(actorId)})
export async function getClientOccurrences(actorId:string,membershipId:string,assignmentId:string,signal?:AbortSignal){
 return decode(clientOccurrenceListSchema,await clientOccurrenceRead(actorId,membershipId,assignmentId,undefined,signal))
}
export async function getClientOccurrence(actorId:string,membershipId:string,assignmentId:string,occurrenceId:string,signal?:AbortSignal){
 const value=decode(z.strictObject({occurrence:occurrenceDetailSchema}),await clientOccurrenceRead(actorId,membershipId,assignmentId,occurrenceId,signal)).occurrence
 if(value.id!==occurrenceId)throw new ProtocolError()
 return value
}
export async function getPsychOccurrences(actorId:string,cardId:string,assignmentId:string,signal?:AbortSignal){
 return decode(psychOccurrenceListSchema,await request(psychPath(cardId,assignmentId),{headers:psychHeader(actorId),signal,redirect:'error',referrerPolicy:'no-referrer'}))
}
export async function decideOccurrence(actorId:string,cardId:string,assignmentId:string,occurrenceId:string,input:OccurrenceDecisionInput,signal?:AbortSignal){
 const checked=occurrenceDecisionInputSchema.parse(input)
 const result=decode(z.strictObject({decision:decisionSchema,series:psychOccurrenceListSchema}),await request(psychPath(cardId,assignmentId)+'/'+uuid.parse(occurrenceId)+'/decision',{headers:psychHeader(actorId),method:'POST',body:JSON.stringify(checked),signal,redirect:'error',referrerPolicy:'no-referrer'}))
 const target=result.series.items.find(i=>i.id===occurrenceId)
 if(!target||result.decision.revision!==checked.expectedRevision+1||result.decision.kind!==checked.kind||checked.kind==='TRANSFER'&&result.decision.plannedDate!==checked.plannedDate||!target.decisions.some(d=>d.id===result.decision.id&&d.revision===result.decision.revision&&d.kind===result.decision.kind&&d.plannedDate===result.decision.plannedDate&&d.opensOn===result.decision.opensOn&&d.previousPlannedDate===result.decision.previousPlannedDate&&d.previousOpensOn===result.decision.previousOpensOn&&d.createdAt===result.decision.createdAt))throw new ProtocolError()
 return result
}
