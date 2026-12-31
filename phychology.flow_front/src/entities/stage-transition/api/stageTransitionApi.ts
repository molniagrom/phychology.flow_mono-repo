import {z} from 'zod'
import {ProtocolError,request} from '../../../shared/api/http.ts'
import {decode} from '../../../shared/api/validation.ts'
import {stageTransitionContextSchema,stageTransitionInputSchema,stageTransitionReceiptSchema,type StageTransitionInput} from '../model/schemas.ts'
const id=z.uuid()
const path=(cardId:string)=>'/psychologist/client-cards/'+id.parse(cardId)+'/stage-transition'
const options=(actorId:string,signal?:AbortSignal):RequestInit=>({signal,headers:{'X-Expected-Psychologist-Id':id.parse(actorId)},redirect:'error',referrerPolicy:'no-referrer'})
export async function getStageTransition(actorId:string,cardId:string,signal?:AbortSignal){return decode(stageTransitionContextSchema,await request(path(cardId),options(actorId,signal)))}
export async function confirmStageTransition(actorId:string,cardId:string,input:StageTransitionInput,expected:{protocolVersionId:string;fromStageId:string},signal?:AbortSignal){
 const body=stageTransitionInputSchema.parse(input)
 const receipt=decode(z.strictObject({transition:stageTransitionReceiptSchema}),await request(path(cardId),{...options(actorId,signal),method:'POST',body:JSON.stringify(body)})).transition
 if(receipt.protocolVersionId!==id.parse(expected.protocolVersionId)||receipt.fromStageId!==id.parse(expected.fromStageId)||receipt.toStageId!==body.targetStageId||receipt.fromRevision!==body.expectedStageRevision)throw new ProtocolError()
 return receipt
}
