import {z} from 'zod'
import {request,ProtocolError} from '../../../shared/api/http.ts'
import {decode} from '../../../shared/api/validation.ts'
import {clientResultTrendRead} from '../../client-session/index.ts'
import type {ResultHistoryScope} from '../model/schemas.ts'
import {TREND_LIMIT,trendSchema,type TrendSelection} from '../model/trend.ts'
export async function readResultTrend(scope:ResultHistoryScope,selection:TrendSelection,signal?:AbortSignal){
 const id=z.uuid(),versionId=id.parse(selection.versionId),scaleId=id.parse(selection.scaleId),limit=TREND_LIMIT,methodKind=selection.aggregation==='MANUAL'?'EXTERNAL' as const:undefined
 const raw=scope.role==='CLIENT'?await clientResultTrendRead(scope.actorId,scope.membershipId,versionId,scaleId,limit,signal,methodKind):
  await request('/psychologist/client-cards/'+id.parse(scope.cardId)+'/results/trend?'+new URLSearchParams({versionId,scaleId,limit:String(limit),...(methodKind?{methodKind}:{})}),{headers:{'X-Expected-Psychologist-Id':id.parse(scope.actorId)},signal,redirect:'error',referrerPolicy:'no-referrer'})
 const result=decode(trendSchema,raw)
 if(result.test.versionId!==versionId||result.scale.scaleId!==scaleId||result.scale.aggregation!==selection.aggregation||selection.aggregation==='MANUAL'&&(!('label' in result.scale)||result.scale.label!==selection.label)||result.limit!==limit||result.test.versionNumber!==selection.versionNumber||result.test.title!==selection.title)throw new ProtocolError()
 return result
}