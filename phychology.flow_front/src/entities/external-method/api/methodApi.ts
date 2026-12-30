import {z} from 'zod'
import {request,ProtocolError} from '../../../shared/api/http.ts'
import {decode} from '../../../shared/api/validation.ts'
import {externalMethodSchema,methodInputSchema,methodPageSchema,EXTERNAL_METHOD_LIMIT,type ExternalMethodInput} from '../model/schemas.ts'
const id=z.uuid(),path='/psychologist/external-methods'
const options=(actorId:string,signal?:AbortSignal)=>({headers:{'X-Expected-Psychologist-Id':id.parse(actorId)},signal,redirect:'error' as const,referrerPolicy:'no-referrer' as const})
const envelope=z.strictObject({method:externalMethodSchema})
const matches=(method:z.infer<typeof externalMethodSchema>,input:ExternalMethodInput)=>method.title===input.title&&method.fields.length===input.fields.length&&method.fields.every((f,i)=>f.label===input.fields[i].label&&f.min===input.fields[i].min&&f.max===input.fields[i].max)
export async function getExternalMethods(actorId:string,page:number,signal?:AbortSignal){
 const checked=z.int().min(1).max(10000).parse(page),limit=EXTERNAL_METHOD_LIMIT
 const p=decode(methodPageSchema,await request(path+'?'+new URLSearchParams({page:String(checked),limit:String(limit)}),options(actorId,signal)))
 if(p.page!==checked||p.limit!==limit)throw new ProtocolError()
 return p
}
export async function getExternalMethodVersion(actorId:string,versionId:string,signal?:AbortSignal){
 const result=decode(envelope,await request(path+'/versions/'+id.parse(versionId),options(actorId,signal))).method
 if(result.versionId!==versionId)throw new ProtocolError()
 return result
}
export async function createExternalMethod(actorId:string,input:ExternalMethodInput,clientRequestId:string,signal?:AbortSignal){
 const checked=methodInputSchema.parse(input)
 const result=decode(envelope,await request(path,{...options(actorId,signal),method:'POST',body:JSON.stringify({clientRequestId:id.parse(clientRequestId),...checked})})).method
 if(result.versionNumber!==1||!matches(result,checked))throw new ProtocolError()
 return result
}
export async function publishExternalMethodVersion(actorId:string,methodId:string,expectedVersionId:string,input:ExternalMethodInput,signal?:AbortSignal){
 const body={expectedVersionId:id.parse(expectedVersionId),...methodInputSchema.parse(input)}
 const result=decode(envelope,await request(path+'/'+id.parse(methodId)+'/versions',{...options(actorId,signal),method:'POST',body:JSON.stringify(body)})).method
 if(result.methodId!==methodId||result.versionId===expectedVersionId||!matches(result,body))throw new ProtocolError()
 return result
}