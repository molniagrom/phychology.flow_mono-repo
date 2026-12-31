import {
  availableVisibility,continuationInputSchema,confirmContinuation,previewContinuation,
  type ContinuationConfirmation,type ContinuationInput,type ContinuationScope,
} from '../../../entities/assignment/index.ts'
import {getSession} from '../../../entities/session/index.ts'
import {ApiError} from '../../../shared/api/http.ts'

export type ContinuationKind=ContinuationInput['kind']
export const emptyFields={additional:'',total:'',mode:'',interval:'',missedPolicy:'',date:'',timeZone:'',early:'',visibility:''}
export type ContinuationFields=typeof emptyFields

const integer=(value:string)=>/^\d+$/.test(value)?Number(value):NaN
export function continuationDraft(kind:ContinuationKind,expectedTotal:number,templateKind:'SCORED'|'UNSCORED',fields:ContinuationFields){
  if(kind==='NEW'&&!availableVisibility(templateKind,fields.visibility))return null
  const draft=kind==='EXTEND'?{kind,expectedTotal,additionalSlots:integer(fields.additional)}:{
    kind,expectedTotal,resultVisibility:fields.visibility,
    schedule:{
      mode:fields.mode,firstDate:fields.date,timeZone:fields.timeZone.trim(),total:integer(fields.total),
      earlyOpeningDays:integer(fields.early),intervalDays:integer(fields.interval),
      ...(fields.mode==='calendar'?{missedPolicy:fields.missedPolicy}:{}),
    },
  }
  const parsed=continuationInputSchema.safeParse(draft)
  return parsed.success?parsed.data:null
}

async function verify(actorId:string,signal:AbortSignal){
  signal.throwIfAborted()
  const actor=await getSession(signal)
  signal.throwIfAborted()
  if(actor?.id!==actorId)throw new ApiError(401,'SESSION_CHANGED')
}

export async function verifiedContinuation(scope:ContinuationScope,input:ContinuationInput|ContinuationConfirmation,signal:AbortSignal){
  await verify(scope.actorId,signal)
  signal.throwIfAborted()
  const result='clientRequestId' in input
    ?await confirmContinuation(scope,input,signal)
    :await previewContinuation(scope,input,signal)
  await verify(scope.actorId,signal)
  signal.throwIfAborted()
  return result
}
