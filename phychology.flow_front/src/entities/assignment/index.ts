import {z} from 'zod'
import {queryOptions} from '@tanstack/react-query'
import {ProtocolError,request} from '../../shared/api/http.ts'
import {decode} from '../../shared/api/validation.ts'
import {externalInputSchema} from '../test-template/index.ts'
import {clientCardsKey} from '../client-card/index.ts'
import {clientPrivateRead} from '../client-session/index.ts'

const uuid=z.uuid(),stamp=z.iso.datetime(),civil=z.iso.date().refine(s=>!s.startsWith('0000-'))
export const ASSIGNMENT_LIMIT=20
const title=z.string().min(1).max(200).refine(s=>s===s.trim()&&!s.includes('\u0000'))
const normalizeZone=(s:string)=>{if(s!=='UTC'&&!/^[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+){1,3}$/.test(s))return null;try{return new Intl.DateTimeFormat('en-US',{timeZone:s}).resolvedOptions().timeZone??null}catch{return null}}
const timeZone=z.string().max(128).refine(s=>normalizeZone(s)!==null).transform(s=>normalizeZone(s)!)
const scheduleInput=z.strictObject({mode:z.literal('single'),firstDate:civil,timeZone,earlyOpeningDays:z.int().min(0).max(30),total:z.literal(1)})
const scheduleSchema=scheduleInput.extend({opensOn:civil,availability:z.enum(['NOT_YET_OPEN','AVAILABLE_EARLY','AVAILABLE'])})
 .refine(s=>Date.parse(s.firstDate+'T00:00:00Z')-Date.parse(s.opensOn+'T00:00:00Z')===s.earlyOpeningDays*86400000)
const visibility=z.enum(['FULL','AFTER_REVIEW'])
const builtInInput=z.strictObject({kind:z.literal('BUILT_IN'),versionId:uuid,resultVisibility:visibility})
const noControls=(s:string)=>[...s].every(ch=>{const n=ch.charCodeAt(0);return n>31&&(n<127||n>159)})
const externalSource=z.strictObject({kind:z.literal('EXTERNAL'),title:z.string().max(200).refine(noControls).transform(s=>s.trim()).pipe(z.string().min(1)),url:externalInputSchema.shape.url.transform(s=>new URL(s).href),sourceNote:z.string().max(500).refine(noControls)})
export const assignmentInputSchema=z.strictObject({clientRequestId:uuid,schedule:scheduleInput,source:z.discriminatedUnion('kind',[builtInInput,externalSource])})
export type AssignmentInput=z.infer<typeof assignmentInputSchema>
const builtInSummary=z.strictObject({kind:z.literal('BUILT_IN'),versionId:uuid,versionNumber:z.int().positive(),title})
const externalSummary=z.strictObject({kind:z.literal('EXTERNAL'),title})
const psychSource=z.discriminatedUnion('kind',[builtInSummary.extend({resultVisibility:visibility}),externalSource])
const base={id:uuid,schedule:scheduleSchema,createdAt:stamp}
const psychSchema=z.strictObject({...base,cardId:uuid,protocolVersionId:uuid,stageId:uuid,source:psychSource})
const clientSchema=z.strictObject({...base,source:z.discriminatedUnion('kind',[builtInSummary,externalSummary])})
const text=(n:number)=>z.string().max(n).refine(s=>!s.includes('\u0000'))
const questionBase={id:uuid,prompt:text(500).refine(s=>s.trim().length>0),required:z.boolean()}
const bound=z.int().min(-1000000).max(1000000).nullable()
const questionSchema=z.discriminatedUnion('type',[
 z.strictObject({...questionBase,type:z.literal('TEXT')}),
 z.strictObject({...questionBase,type:z.literal('SINGLE_CHOICE'),options:z.array(text(200).refine(s=>s.trim().length>0)).min(2).max(20).refine(a=>new Set(a.map(s=>s.trim())).size===a.length)}),
 z.strictObject({...questionBase,type:z.literal('NUMBER'),min:bound,max:bound}).refine(q=>q.min===null||q.max===null||q.min<=q.max),
])
const contentSchema=z.discriminatedUnion('kind',[
 z.strictObject({kind:z.literal('BUILT_IN'),title,instructions:text(2000),questions:z.array(questionSchema).min(1).max(60).refine(q=>new Set(q.map(x=>x.id)).size===q.length)}),
 z.strictObject({kind:z.literal('EXTERNAL'),title,url:externalInputSchema.shape.url}),
])
const clientDetailSchema=clientSchema.extend({content:contentSchema}).refine(a=>a.source.kind===a.content.kind&&a.source.title===a.content.title&&a.schedule.availability!=='NOT_YET_OPEN')
export type PsychAssignment=z.infer<typeof psychSchema>
export type ClientAssignment=z.infer<typeof clientSchema>
export type ClientAssignmentDetail=z.infer<typeof clientDetailSchema>
export type AssignmentSchedule=z.infer<typeof scheduleSchema>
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
export async function createAssignment(actorId:string,cardId:string,input:AssignmentInput,signal?:AbortSignal){
 const checked=assignmentInputSchema.parse(input)
 const assignment=decode(z.strictObject({assignment:psychSchema}),await request(psychPath(cardId),{headers:psychHeaders(actorId),method:'POST',body:JSON.stringify(checked),signal,redirect:'error',referrerPolicy:'no-referrer'})).assignment
 const s=assignment.schedule
 if(assignment.cardId!==cardId||s.firstDate!==checked.schedule.firstDate||s.timeZone!==checked.schedule.timeZone||s.earlyOpeningDays!==checked.schedule.earlyOpeningDays||assignment.source.kind!==checked.source.kind)throw new ProtocolError()
 if(checked.source.kind==='BUILT_IN'&&(assignment.source.kind!=='BUILT_IN'||assignment.source.versionId!==checked.source.versionId||assignment.source.resultVisibility!==checked.source.resultVisibility))throw new ProtocolError()
 if(checked.source.kind==='EXTERNAL'&&(assignment.source.kind!=='EXTERNAL'||assignment.source.title!==checked.source.title.trim()||assignment.source.url!==checked.source.url||assignment.source.sourceNote!==checked.source.sourceNote))throw new ProtocolError()
 return assignment
}
// Client endpoints remain same-origin, no redirect/referrer, no query cache for client private content.
async function clientGet(actorId:string,path:string,signal?:AbortSignal){
 return clientPrivateRead(actorId,path,signal)
}
export async function getClientAssignments(actorId:string,membershipId:string,page:number,signal?:AbortSignal){
 const result=decodePage(clientSchema,await clientGet(actorId,clientPath(membershipId)+pageParams(page),signal),page)
 if(new Set(result.items.map(a=>a.id)).size!==result.items.length)throw new ProtocolError()
 return result
}
export async function getClientAssignment(actorId:string,membershipId:string,assignmentId:string,signal?:AbortSignal){
 const result=decode(z.strictObject({assignment:clientDetailSchema}),await clientGet(actorId,clientPath(membershipId)+'/'+uuid.parse(assignmentId),signal)).assignment
 if(result.id!==assignmentId)throw new ProtocolError()
 return result
}
export const assignmentsKey=(actorId:string,cardId:string)=>[...clientCardsKey(actorId),'assignments',cardId] as const
export const assignmentsOptions=(actorId:string,cardId:string,page:number,epoch=0)=>queryOptions({
 queryKey:[...assignmentsKey(actorId,cardId),page,epoch],queryFn:({signal})=>getPsychAssignments(actorId,cardId,page,signal),
 gcTime:0,staleTime:0,retry:false,refetchOnMount:'always',refetchOnWindowFocus:false,networkMode:'always',
})
