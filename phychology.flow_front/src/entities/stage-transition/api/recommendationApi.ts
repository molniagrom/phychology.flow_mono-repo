import {z} from 'zod'
import {ProtocolError,request} from '../../../shared/api/http.ts'
import {decode} from '../../../shared/api/validation.ts'
import {recommendationSaveSchema,recommendationSettingsSchema,transitionPreviewInputSchema,transitionPreviewSchema,transitionConfirmInputSchema,transitionConfirmReceiptSchema,type RecommendationInput,type TransitionPreviewInput,type TransitionConfirmInput} from '../model/recommendationSchemas.ts'
const id=z.uuid()
const cfg=(protocolVersionId:string,stageId:string)=>'/psychologist/protocols/versions/'+id.parse(protocolVersionId)+'/stages/'+id.parse(stageId)+'/recommendations'
const path=(cardId:string)=>'/psychologist/client-cards/'+id.parse(cardId)+'/stage-transition/'
const options=(actorId:string,signal?:AbortSignal):RequestInit=>({signal,headers:{'X-Expected-Psychologist-Id':id.parse(actorId)},redirect:'error',referrerPolicy:'no-referrer'})
export async function getRecommendations(actorId:string,protocolVersionId:string,stageId:string,signal?:AbortSignal){
 return decode(recommendationSettingsSchema,await request(cfg(protocolVersionId,stageId),options(actorId,signal)))
}
export async function saveRecommendations(actorId:string,protocolVersionId:string,stageId:string,expectedRevision:number,items:RecommendationInput[],signal?:AbortSignal){
 const body=recommendationSaveSchema.parse({expectedRevision,items})
 const result=decode(recommendationSettingsSchema,await request(cfg(protocolVersionId,stageId),{...options(actorId,signal),method:'PUT',body:JSON.stringify(body)}))
 if(result.revision!==body.expectedRevision+1||result.items.length!==body.items.length||body.items.some(input=>!result.items.some(output=>input.kind===output.kind&&(input.kind==='BUILT_IN'&&output.kind==='BUILT_IN'?input.versionId===output.versionId:input.kind==='EXTERNAL'&&output.kind==='EXTERNAL'&&input.methodVersionId===output.methodVersionId&&input.title===output.title&&'url' in output&&new URL(input.url).href===new URL(output.url).href&&input.sourceNote===output.sourceNote))))throw new ProtocolError()
 return result
}
export async function previewTransition(actorId:string,cardId:string,input:TransitionPreviewInput,signal?:AbortSignal){
 const body=transitionPreviewInputSchema.parse(input)
 const result=decode(transitionPreviewSchema,await request(path(cardId)+'preview',{...options(actorId,signal),method:'POST',body:JSON.stringify(body)}))
 const logical=new Set<string>()
 if(result.items.length!==body.items.length||result.items.some(i=>{const row=body.items.find(row=>row.clientRequestId===i.clientRequestId);if(!row)return true;const key=row.source.kind+':'+i.logicalId;if(logical.has(key))return true;logical.add(key);return i.conflicts.some(c=>c.assignment.cardId!==cardId||c.assignment.source.kind!==row.source.kind||c.assignment.schedule.availability==='FINISHED'||c.assignment.schedule.availability==='COMPLETED'||c.assignment.schedule.availability==='ENDED_WITH_MISSES')}))throw new ProtocolError()
 return result
}
export async function confirmTransition(actorId:string,cardId:string,input:TransitionConfirmInput,expected:{protocolVersionId:string;fromStageId:string},signal?:AbortSignal){
 const body=transitionConfirmInputSchema.parse(input)
 const result=decode(transitionConfirmReceiptSchema,await request(path(cardId)+'confirm',{...options(actorId,signal),method:'POST',body:JSON.stringify(body)}))
 const t=result.transition,created=body.resolutions.filter(r=>r.action!=='CONTINUE'),continued=body.resolutions.filter(r=>r.action==='CONTINUE').flatMap(r=>r.assignmentIds),finished=body.resolutions.filter(r=>r.action==='FINISH_AND_NEW').flatMap(r=>r.assignmentIds)
 if(t.protocolVersionId!==expected.protocolVersionId||t.fromStageId!==expected.fromStageId||t.toStageId!==body.targetStageId||t.fromRevision!==body.expectedStageRevision||result.createdAssignmentIds.length!==created.length||result.continuedAssignmentIds.length!==continued.length||result.finishedAssignmentIds.length!==finished.length||continued.some(id=>!result.continuedAssignmentIds.includes(id))||finished.some(id=>!result.finishedAssignmentIds.includes(id)))throw new ProtocolError()
 return result
}
