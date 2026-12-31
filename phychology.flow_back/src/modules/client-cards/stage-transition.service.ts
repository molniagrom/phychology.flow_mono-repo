import {randomUUID} from 'node:crypto'
import {stageRecommendationService} from './stage-recommendation.service.js'
import {recommendationQueries} from './stage-recommendation.repository.js'
import type {Pool,PoolClient} from 'pg'
import {authorizePsychSession} from '../auth/psych-lock.service.js'
import {AuthError} from '../auth/auth.errors.js'
import {runAssignmentTransaction} from '../test-assignments/assignment.repository.js'
import {stageTransitionQueries,type StageTransitionInput,type StageTransitionRow} from './stage-transition.repository.js'
const missing=()=>new AuthError(404,'NOT_FOUND','Card or stage unavailable')
const conflict=()=>new AuthError(409,'STAGE_TRANSITION_CONFLICT','Stage changed; refresh the selection')
const dto=(row:StageTransitionRow)=>({...row,changedAt:row.changedAt.toISOString()})
export function stageTransitionService(db:PoolClient){
  const queries=stageTransitionQueries(db)
  return {
    recommendations:stageRecommendationService(db),
    async preview(token:unknown,owner:string,cardId:string){
      await authorizePsychSession(db,token,owner)
      const card=await queries.card(owner,cardId,false)
      if(!card)throw missing()
      return {
    ...card,stages:await queries.stages(card.protocolVersionId),recommendations:[]}
    },
    async confirm(token:unknown,owner:string,cardId:string,input:StageTransitionInput){
      await authorizePsychSession(db,token,owner)
      const card=await queries.card(owner,cardId,true)
      if(!card)throw missing()
      const existing=await queries.replay(owner,cardId,input.clientRequestId)
      if(existing){
        if(await recommendationQueries(db).receipt(existing.id))throw conflict()
        if(existing.fromRevision!==input.expectedStageRevision||existing.toStageId!==input.targetStageId)throw conflict()
        return {
    created:false,transition:dto(existing)}
      }
      if(card.stageRevision!==input.expectedStageRevision||card.stageRevision>=2147483647)throw conflict()
      if(card.currentStageId===input.targetStageId)throw new AuthError(422,'VALIDATION_ERROR','Choose a different stage')
      if(!(await queries.stages(card.protocolVersionId)).some(stage=>stage.id===input.targetStageId))throw missing()
      const result=await queries.insert(randomUUID(),owner,cardId,card,input)
      if(!result)throw new Error('Stage transition unavailable')
      return {
    created:true,transition:dto(result)}
    }
  }
}
export type StageTransitionService=ReturnType<typeof stageTransitionService>
export function withStageTransitionTransaction<T>(pool:Pool,work:(service:StageTransitionService)=>Promise<T>){
  return runAssignmentTransaction(pool,db=>work(stageTransitionService(db)))
}
