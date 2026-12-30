import {z} from 'zod'
import {ProtocolError,request} from '../../../shared/api/http.ts'
import {decode} from '../../../shared/api/validation.ts'
import {clientAttemptTransport} from '../../client-session/index.ts'
import {clientAttemptSchema,psychSubmittedSchema,saveAttemptSchema,submitAttemptSchema,sameAnswers,validPinnedAnswers,type SaveAttemptInput,type ClientAttempt} from '../model/schemas.ts'

const uuid=z.uuid()
function checkedAttempt(value:unknown,assignmentId:string):ClientAttempt|null{
 const attempt=decode(z.strictObject({attempt:clientAttemptSchema.nullable()}),value).attempt
 if(attempt&&attempt.assignmentId!==assignmentId)throw new ProtocolError()
 return attempt
}
export async function getClientAttempt(actorId:string,membershipId:string,assignmentId:string,signal?:AbortSignal){
 return checkedAttempt(await clientAttemptTransport(actorId,membershipId,assignmentId,'read',undefined,signal),assignmentId)
}
export async function startClientAttempt(actorId:string,membershipId:string,assignmentId:string,signal?:AbortSignal){
 const attempt=checkedAttempt(await clientAttemptTransport(actorId,membershipId,assignmentId,'start',undefined,signal),assignmentId)
 if(!attempt)throw new ProtocolError()
 return attempt
}
export async function saveClientAttempt(actorId:string,membershipId:string,assignmentId:string,input:SaveAttemptInput,signal?:AbortSignal){
 const checked=saveAttemptSchema.parse(input)
 const attempt=checkedAttempt(await clientAttemptTransport(actorId,membershipId,assignmentId,'save',checked,signal),assignmentId)
 if(!attempt||attempt.status!=='DRAFT'||(attempt.revision!==checked.expectedRevision&&attempt.revision!==checked.expectedRevision+1)||attempt.position!==checked.position||!sameAnswers(attempt.answers,checked.answers))throw new ProtocolError()
 return attempt
}
export async function submitClientAttempt(actorId:string,membershipId:string,assignmentId:string,expectedRevision:number,signal?:AbortSignal){
 const checked=submitAttemptSchema.parse({expectedRevision})
 const attempt=checkedAttempt(await clientAttemptTransport(actorId,membershipId,assignmentId,'submit',checked,signal),assignmentId)
 if(!attempt||attempt.status!=='SUBMITTED'||attempt.revision!==expectedRevision+1)throw new ProtocolError()
 return attempt
}
export async function getPsychSubmittedAttempt(actorId:string,cardId:string,assignmentId:string,signal?:AbortSignal){
 const attempt=decode(z.strictObject({attempt:psychSubmittedSchema.nullable()}),await request('/psychologist/client-cards/'+uuid.parse(cardId)+'/assignments/'+uuid.parse(assignmentId)+'/attempt',{headers:{'X-Expected-Psychologist-Id':uuid.parse(actorId)},signal,redirect:'error',referrerPolicy:'no-referrer'})).attempt
 if(attempt&&(attempt.assignmentId!==assignmentId||!validPinnedAnswers(attempt.answers,attempt.content.questions)||attempt.content.questions.some(q=>q.required&&!attempt.answers.some(a=>a.questionId===q.id))))throw new ProtocolError()
 return attempt
}
