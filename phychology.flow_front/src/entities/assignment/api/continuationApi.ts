import {z} from 'zod'
import {ProtocolError,request} from '../../../shared/api/http.ts'
import {decode} from '../../../shared/api/validation.ts'
import {
  confirmationSchema,continuationInputSchema,previewSchema,receiptSchema,targetTotal,
  type ContinuationInput,type ContinuationConfirmation,
} from '../model/continuation.ts'

export type ContinuationScope={actorId:string;cardId:string;assignmentId:string}
const uuid=z.uuid()
function post({actorId,cardId,assignmentId}:ContinuationScope,step:'preview'|'confirm',payload:ContinuationInput,signal:AbortSignal){
  const path='/psychologist/client-cards/'+uuid.parse(cardId)+'/assignments/'+uuid.parse(assignmentId)+'/continuations/'+step
  return request(path,{
    method:'POST',body:JSON.stringify(payload),headers:{'X-Expected-Psychologist-Id':uuid.parse(actorId)},
    signal,redirect:'error',referrerPolicy:'no-referrer',
  })
}
export async function previewContinuation(scope:ContinuationScope,input:ContinuationInput,signal:AbortSignal){
  const checked=continuationInputSchema.parse(input)
  const preview=decode(previewSchema,await post(scope,'preview',checked,signal))
  const earlyDays=(Date.parse(preview.nextPlannedDate)-Date.parse(preview.nextOpensOn))/86400000
  if(preview.previousTotal!==checked.expectedTotal||preview.total!==targetTotal(checked)||earlyDays<0||earlyDays>30||
    checked.kind==='NEW'&&(preview.nextPlannedDate!==checked.schedule.firstDate||earlyDays!==checked.schedule.earlyOpeningDays))throw new ProtocolError()
  return preview
}
export async function confirmContinuation(scope:ContinuationScope,input:ContinuationConfirmation,signal:AbortSignal){
  const checked=confirmationSchema.parse(input)
  const receipt=decode(receiptSchema,await post(scope,'confirm',checked,signal))
  if(receipt.kind!==checked.kind||receipt.sourceAssignmentId!==scope.assignmentId||
    (receipt.assignmentId===scope.assignmentId)!==(checked.kind==='EXTEND')||
    receipt.previousTotal!==checked.expectedTotal||receipt.total!==targetTotal(checked))throw new ProtocolError()
  return receipt
}
