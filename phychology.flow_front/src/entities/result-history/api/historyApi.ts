import {z} from 'zod'
import {request,ProtocolError} from '../../../shared/api/http.ts'
import {decode} from '../../../shared/api/validation.ts'
import {clientResultHistoryRead} from '../../client-session/index.ts'
import {RESULT_HISTORY_LIMIT,clientHistorySchema,ownerHistorySchema,type ResultHistoryScope} from '../model/schemas.ts'
export async function readResultHistory(scope:ResultHistoryScope,page:number,signal?:AbortSignal){
 const checked=z.int().min(1).max(10000).parse(page),limit=RESULT_HISTORY_LIMIT
 const result=scope.role==='CLIENT'
  ?decode(clientHistorySchema,await clientResultHistoryRead(scope.actorId,scope.membershipId,checked,limit,signal))
  :decode(ownerHistorySchema,await request('/psychologist/client-cards/'+z.uuid().parse(scope.cardId)+'/results?'+new URLSearchParams({page:String(checked),limit:String(limit)}),{headers:{'X-Expected-Psychologist-Id':z.uuid().parse(scope.actorId)},signal,redirect:'error',referrerPolicy:'no-referrer'}))
 if(result.page!==checked||result.limit!==limit)throw new ProtocolError()
 return result
}