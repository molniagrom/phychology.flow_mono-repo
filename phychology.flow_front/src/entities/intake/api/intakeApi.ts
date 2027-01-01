import {z} from 'zod'
import {ProtocolError,request} from '../../../shared/api/http.ts'
import {decode} from '../../../shared/api/validation.ts'
import {clientIntakeTransport} from '../../client-session/index.ts'
import {clientIntakeSchema,ownerIntakeSchema,intakeSaveSchema,intakeSubmitSchema,sameIntake,type IntakeSave} from '../model/schemas.ts'
export type IntakeScope={role:'CLIENT';actorId:string;membershipId:string}|{role:'PSYCHOLOGIST';actorId:string;cardId:string}
export async function getClientIntake(actorId:string,membershipId:string,signal?:AbortSignal){
 return decode(clientIntakeSchema,await clientIntakeTransport(actorId,membershipId,'read',undefined,signal))
}
export async function saveClientIntake(actorId:string,membershipId:string,input:IntakeSave,signal?:AbortSignal){
 const checked=intakeSaveSchema.parse(input)
 const result=decode(clientIntakeSchema,await clientIntakeTransport(actorId,membershipId,'save',checked,signal))
 if(result.status!=='DRAFT'||result.revision<Math.max(1,checked.expectedRevision)||result.revision>checked.expectedRevision+1||result.position!==checked.position||!sameIntake(result.answers,checked.answers))throw new ProtocolError()
 return result
}
export async function submitClientIntake(actorId:string,membershipId:string,expectedRevision:number,signal?:AbortSignal){
 const body=intakeSubmitSchema.parse({schemaVersion:1,expectedRevision})
 const result=decode(clientIntakeSchema,await clientIntakeTransport(actorId,membershipId,'submit',body,signal))
 if(result.status!=='SUBMITTED'||result.revision!==expectedRevision+1)throw new ProtocolError()
 return result
}
export async function getOwnerIntake(actorId:string,cardId:string,signal?:AbortSignal){
 return decode(ownerIntakeSchema,await request('/psychologist/client-cards/'+z.uuid().parse(cardId)+'/intake',{signal,headers:{'X-Expected-Psychologist-Id':z.uuid().parse(actorId)},redirect:'error',referrerPolicy:'no-referrer'}))
}
