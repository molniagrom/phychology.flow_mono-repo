import {z} from 'zod'
import {request,ProtocolError} from '../../../shared/api/http.ts'
import {decode} from '../../../shared/api/validation.ts'
import {clientExternalResultTransport} from '../../client-session/index.ts'
import {externalResultSchema,externalRecordSchema,externalCreateSchema,externalCorrectionSchema,type ExternalResultScope,type ExternalCreate,type ExternalCorrection} from '../model/result.ts'
const uuid=z.uuid()
async function transport(scope:ExternalResultScope,operation:'read'|'create'|'correct',body?:unknown,signal?:AbortSignal){
 if(scope.role==='CLIENT')return clientExternalResultTransport(scope.actorId,scope.membershipId,scope.assignmentId,operation,body,signal)
 return request('/psychologist/client-cards/'+uuid.parse(scope.cardId)+'/assignments/'+uuid.parse(scope.assignmentId)+'/external-result',{headers:{'X-Expected-Psychologist-Id':uuid.parse(scope.actorId)},signal,redirect:'error',referrerPolicy:'no-referrer',...(operation==='read'?{}:{method:operation==='create'?'POST':'PATCH',body:JSON.stringify(body)})})
}
export async function getExternalResult(scope:ExternalResultScope,signal?:AbortSignal){
 const result=decode(externalResultSchema,await transport(scope,'read',undefined,signal))
 if(result.method.versionId!==scope.methodVersionId||scope.role==='CLIENT'&&result.canEdit&&result.record?.authorRole!=='CLIENT')throw new ProtocolError()
 return result
}
export async function saveExternalResult(scope:ExternalResultScope,input:ExternalCreate|ExternalCorrection,signal?:AbortSignal){
 const correction='expectedRevision' in input
 const body=correction?externalCorrectionSchema.parse(input):externalCreateSchema.parse(input)
 const record=decode(z.strictObject({record:externalRecordSchema}),await transport(scope,correction?'correct':'create',body,signal)).record
 const firstRevision='expectedRevision' in body?body.expectedRevision+1:1
 if(record.method.versionId!==scope.methodVersionId||record.revision<firstRevision||record.values.length!==body.values.length||record.values.some(v=>!body.values.some(p=>p.fieldId===v.fieldId&&(record.revision>firstRevision||p.value===v.value)))||'date' in body&&(record.date!==body.date||record.authorRole!==scope.role))throw new ProtocolError()
 return record
}