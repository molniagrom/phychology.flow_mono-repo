import {z} from 'zod'
import {ProtocolError,request} from '../../../shared/api/http.ts'
import {decode} from '../../../shared/api/validation.ts'
import {clientAttemptTransport} from '../../client-session/index.ts'
import type {OccurrenceRef} from '../../occurrence/index.ts'
import {clientAttemptSchema,recurringAttemptSchema,psychSubmittedSchema,recurringPsychSubmittedSchema,saveAttemptSchema,submitAttemptSchema,sameAnswers,validPinnedAnswers,type SaveAttemptInput,type ClientAttempt} from '../model/schemas.ts'

const uuid=z.uuid()
function checkedAttempt(value:unknown,assignmentId:string,occurrence?:OccurrenceRef):ClientAttempt|null{
 const attempt=occurrence?decode(z.strictObject({attempt:recurringAttemptSchema.nullable()}),value).attempt:decode(z.strictObject({attempt:clientAttemptSchema.nullable()}),value).attempt
 if(attempt&&(attempt.assignmentId!==assignmentId||occurrence&&(!("occurrenceId" in attempt)||!("slotNo" in attempt)||attempt.occurrenceId!==occurrence.occurrenceId||attempt.slotNo!==occurrence.slotNo)))throw new ProtocolError()
 return attempt
}
export async function getClientAttempt(actorId:string,membershipId:string,assignmentId:string,signal?:AbortSignal,occurrence?:OccurrenceRef){
 return checkedAttempt(await clientAttemptTransport(actorId,membershipId,assignmentId,'read',undefined,signal,occurrence?.occurrenceId),assignmentId,occurrence)
}
export async function startClientAttempt(actorId:string,membershipId:string,assignmentId:string,signal?:AbortSignal,occurrence?:OccurrenceRef){
 const attempt=checkedAttempt(await clientAttemptTransport(actorId,membershipId,assignmentId,'start',undefined,signal,occurrence?.occurrenceId),assignmentId,occurrence)
 if(!attempt)throw new ProtocolError()
 return attempt
}
export async function saveClientAttempt(actorId:string,membershipId:string,assignmentId:string,input:SaveAttemptInput,signal?:AbortSignal,occurrence?:OccurrenceRef){
 const checked=saveAttemptSchema.parse(input)
 const attempt=checkedAttempt(await clientAttemptTransport(actorId,membershipId,assignmentId,'save',checked,signal,occurrence?.occurrenceId),assignmentId,occurrence)
 if(!attempt||attempt.status!=='DRAFT'||(attempt.revision!==checked.expectedRevision&&attempt.revision!==checked.expectedRevision+1)||attempt.position!==checked.position||!sameAnswers(attempt.answers,checked.answers))throw new ProtocolError()
 return attempt
}
export async function submitClientAttempt(actorId:string,membershipId:string,assignmentId:string,expectedRevision:number,signal?:AbortSignal,occurrence?:OccurrenceRef){
 const checked=submitAttemptSchema.parse({expectedRevision})
 const attempt=checkedAttempt(await clientAttemptTransport(actorId,membershipId,assignmentId,'submit',checked,signal,occurrence?.occurrenceId),assignmentId,occurrence)
 if(!attempt||attempt.status!=='SUBMITTED'||attempt.revision!==expectedRevision+1)throw new ProtocolError()
 return attempt
}
export async function getPsychSubmittedAttempt(actorId:string,cardId:string,assignmentId:string,signal?:AbortSignal,occurrence?:OccurrenceRef){
 const raw=await request('/psychologist/client-cards/'+uuid.parse(cardId)+'/assignments/'+uuid.parse(assignmentId)+(occurrence?'/occurrences/'+uuid.parse(occurrence.occurrenceId):'')+'/attempt',{headers:{'X-Expected-Psychologist-Id':uuid.parse(actorId)},signal,redirect:'error',referrerPolicy:'no-referrer'})
 const attempt=occurrence?decode(z.strictObject({attempt:recurringPsychSubmittedSchema.nullable()}),raw).attempt:decode(z.strictObject({attempt:psychSubmittedSchema.nullable()}),raw).attempt
 if(attempt&&(attempt.assignmentId!==assignmentId||occurrence&&(!('occurrenceId' in attempt)||!('slotNo' in attempt)||attempt.occurrenceId!==occurrence.occurrenceId||attempt.slotNo!==occurrence.slotNo)||!validPinnedAnswers(attempt.answers,attempt.content.questions)||attempt.content.questions.some(q=>q.required&&!attempt.answers.some(a=>a.questionId===q.id))))throw new ProtocolError()
 return attempt
}
