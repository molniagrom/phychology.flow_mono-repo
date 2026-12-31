import {getSession} from '../../../entities/session/model/session.ts'
import {getClientCard} from '../../../entities/client-card/index.ts'
import {getStageTransition} from '../../../entities/stage-transition/api/stageTransitionApi.ts'
import {ApiError,ProtocolError} from '../../../shared/api/http.ts'
export type StageScope={actorId:string;cardId:string;protocolVersionId:string}
export async function verifyStageActor(scope:StageScope,signal?:AbortSignal){
 const actor=await getSession(signal)
 if(signal?.aborted)throw new DOMException('Aborted','AbortError')
 if(actor?.id!==scope.actorId)throw new ApiError(409,'SESSION_CHANGED')
}
export async function loadVerifiedStageContext(scope:StageScope,signal?:AbortSignal){
 await verifyStageActor(scope,signal)
 const context=await getStageTransition(scope.actorId,scope.cardId,signal)
 const card=await getClientCard(scope.actorId,scope.cardId,signal)
 await verifyStageActor(scope,signal)
 if(card.invitation.status!=='CONSUMED'||card.protocolVersionId!==scope.protocolVersionId||context.protocolVersionId!==scope.protocolVersionId)throw new ApiError(409,'SESSION_CHANGED')
 // If a second browser changed stage between GETs, do not review an obsolete preview.
 if(context.currentStageId!==card.stageId||context.stages.find(stage=>stage.id===context.currentStageId)?.title!==card.stageTitle)throw new ProtocolError()
 return context
}
