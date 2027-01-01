import {z} from 'zod'
import {ProtocolError,request} from '../../../shared/api/http.ts'
import {decode} from '../../../shared/api/validation.ts'
import {clientPrivateRead} from '../../client-session/index.ts'
import {ASSIGNMENT_LIMIT,assignmentCreateInputSchema,psychSchema,clientSchema,clientDetailSchema,type AssignmentCreateInput} from '../model/schemas.ts'

const uuid=z.uuid()
const psychPath=(cardId:string)=>'/psychologist/client-cards/'+uuid.parse(cardId)+'/assignments'
const clientPath=(membershipId:string)=>'/memberships/'+uuid.parse(membershipId)+'/assignments'
const psychHeaders=(actorId:string)=>({'X-Expected-Psychologist-Id':uuid.parse(actorId)})
const pageParams=(page:number)=>'?'+new URLSearchParams({page:String(z.int().min(1).max(10000).parse(page)),limit:String(ASSIGNMENT_LIMIT)})
function decodePage<T extends z.ZodType>(item:T,data:unknown,page:number){
 const result=decode(z.strictObject({items:z.array(item),page:z.int().min(1).max(10000),limit:z.int().min(1).max(50),total:z.int().nonnegative()}),data)
 if(result.page!==page||result.limit!==ASSIGNMENT_LIMIT||result.items.length>result.limit||result.items.length&&result.total<(page-1)*result.limit+result.items.length)throw new ProtocolError()
 return result
}
export async function getPsychAssignments(actorId:string,cardId:string,page:number,signal?:AbortSignal){
 const result=decodePage(psychSchema,await request(psychPath(cardId)+pageParams(page),{headers:psychHeaders(actorId),signal,redirect:'error',referrerPolicy:'no-referrer'}),page)
 if(result.items.some(a=>a.cardId!==cardId)||new Set(result.items.map(a=>a.id)).size!==result.items.length)throw new ProtocolError()
 return result
}
export async function createAssignment(actorId:string,cardId:string,input:AssignmentCreateInput,signal?:AbortSignal){
 const checked=assignmentCreateInputSchema.parse(input)
 const {assignment,originalTotal}=decode(z.strictObject({assignment:psychSchema,originalTotal:z.int().min(2).max(59).optional()}),await request(psychPath(cardId),{headers:psychHeaders(actorId),method:'POST',body:JSON.stringify(checked),signal,redirect:'error',referrerPolicy:'no-referrer'}))
 const s=assignment.schedule
 if(originalTotal!==undefined&&(assignment.source.kind!=='BUILT_IN'||s.mode==='single'||originalTotal>=s.total))throw new ProtocolError()
 if(assignment.cardId!==cardId||s.firstDate!==checked.schedule.firstDate||s.timeZone!==checked.schedule.timeZone||s.earlyOpeningDays!==checked.schedule.earlyOpeningDays||s.mode!==checked.schedule.mode||(originalTotal??s.total)!==checked.schedule.total||assignment.source.kind!==checked.source.kind)throw new ProtocolError()
 if(checked.schedule.mode!=='single'&&(s.mode==='single'||s.intervalDays!==checked.schedule.intervalDays)||checked.schedule.mode==='calendar'&&(s.mode!=='calendar'||s.missedPolicy!==checked.schedule.missedPolicy))throw new ProtocolError()
 if(checked.source.kind==='BUILT_IN'&&(assignment.source.kind!=='BUILT_IN'||assignment.source.versionId!==checked.source.versionId||assignment.source.resultVisibility!==checked.source.resultVisibility))throw new ProtocolError()
 if(checked.source.kind==='EXTERNAL'){
  if(assignment.source.kind!=='EXTERNAL'||assignment.source.methodVersionId!==checked.source.methodVersionId)throw new ProtocolError()
  if('catalogVersionId' in checked.source){if(assignment.source.catalogVersionId!==checked.source.catalogVersionId)throw new ProtocolError()}
  else if(assignment.source.catalogVersionId!==undefined||assignment.source.title!==checked.source.title.trim()||assignment.source.sourceNote!==checked.source.sourceNote||('url' in assignment.source&&assignment.source.url!==checked.source.url))throw new ProtocolError()
 }
 return assignment
}
// Client endpoints remain same-origin, no redirect/referrer, no query cache for client private content.
async function clientGet(actorId:string,path:string,signal?:AbortSignal){
 return clientPrivateRead(actorId,path,signal)
}
export async function getClientAssignments(actorId:string,membershipId:string,page:number,signal?:AbortSignal){
 const result=decodePage(clientSchema,await clientGet(actorId,clientPath(membershipId)+pageParams(page),signal),page)
 if(result.items.some(a=>a.source.kind==='EXTERNAL'&&a.schedule.mode!=='single')||new Set(result.items.map(a=>a.id)).size!==result.items.length)throw new ProtocolError()
 return result
}
export async function getClientAssignment(actorId:string,membershipId:string,assignmentId:string,signal?:AbortSignal){
 const result=decode(z.strictObject({assignment:clientDetailSchema}),await clientGet(actorId,clientPath(membershipId)+'/'+uuid.parse(assignmentId),signal)).assignment
 if(result.id!==assignmentId)throw new ProtocolError()
 return result
}
