import {z} from 'zod'
import {builtInAssignmentContentSchema} from '../../assignment/index.ts'
const uuid=z.uuid(),civil=z.iso.date().refine(s=>!s.startsWith('0000-')),revision=z.int().min(0).max(2147483647)
export const decisionSchema=z.strictObject({id:uuid,revision:z.int().min(1).max(2147483647),kind:z.enum(['CANCEL','TRANSFER']),previousPlannedDate:civil,previousOpensOn:civil,plannedDate:civil.nullable(),opensOn:civil.nullable(),createdAt:z.iso.datetime()})
 .refine(d=>d.previousOpensOn<=d.previousPlannedDate&&(d.kind==='CANCEL'?d.plannedDate===null&&d.opensOn===null:d.plannedDate!==null&&d.opensOn!==null&&d.opensOn<=d.plannedDate))
export type OccurrenceDecision=z.infer<typeof decisionSchema>
const occurrenceBase=z.strictObject({
 id:uuid,slotNo:z.int().min(1).max(60),plannedDate:civil,opensOn:civil,
 nominalPlannedDate:civil,nominalOpensOn:civil,
 status:z.enum(['NOT_YET_OPEN','AVAILABLE_EARLY','AVAILABLE','MISSED','SUBMITTED','PAUSED','CANCELLED','FINISHED']),
 submittedAt:z.iso.datetime().nullable(),completedOn:civil.nullable(),
})
function validOccurrence(item:z.infer<typeof occurrenceBase>){
 return item.opensOn<=item.plannedDate&&item.nominalOpensOn<=item.nominalPlannedDate&&(item.status==='SUBMITTED'?item.submittedAt!==null&&item.completedOn!==null:item.submittedAt===null&&item.completedOn===null)
}
export const occurrenceSchema=occurrenceBase.refine(validOccurrence)
const psychBase=occurrenceBase.extend({decisionRevision:revision,decisions:z.array(decisionSchema),canCancel:z.boolean(),transferWindow:z.strictObject({earliestDate:civil,latestDate:civil}).refine(w=>w.earliestDate<=w.latestDate).nullable()})
export const psychOccurrenceSchema=psychBase.refine(item=>{
 if(!validOccurrence(item)||item.decisionRevision!==item.decisions.length||new Set(item.decisions.map(d=>d.id)).size!==item.decisions.length||item.canCancel&&item.status!=='MISSED'||item.transferWindow&&item.status!=='MISSED')return false
 let plannedDate=item.nominalPlannedDate,opensOn=item.nominalOpensOn,cancelled=false
 for(const [index,d] of item.decisions.entries()){
  if(cancelled||d.revision!==index+1||d.previousPlannedDate!==plannedDate||d.previousOpensOn!==opensOn)return false
  if(d.kind==='CANCEL')cancelled=true
  else{if(d.plannedDate===null||d.opensOn===null)return false;plannedDate=d.plannedDate;opensOn=d.opensOn}
 }
 return item.plannedDate===plannedDate&&item.opensOn===opensOn&&cancelled===(item.status==='CANCELLED')
})
const commonList={completed:z.int().min(0).max(60),cancelled:z.int().min(0).max(60),total:z.int().min(2).max(60),nextOccurrenceId:uuid.nullable(),finishedAt:z.iso.datetime().optional()}
function validList(list:{items:z.infer<typeof occurrenceSchema>[];completed:number;cancelled:number;total:number;nextOccurrenceId:string|null;finishedAt?:string}){
 const current=list.items.find(item=>item.id===list.nextOccurrenceId)
 if(list.finishedAt!==undefined&&list.nextOccurrenceId!==null||list.finishedAt===undefined&&list.items.some(i=>i.status==='FINISHED'))return false
 return list.items.length<=list.total&&list.completed===list.items.filter(i=>i.status==='SUBMITTED').length&&list.cancelled===list.items.filter(i=>i.status==='CANCELLED').length&&list.completed+list.cancelled<=list.total&&
  new Set(list.items.map(i=>i.id)).size===list.items.length&&list.items.every((i,index)=>i.slotNo===index+1)&&
  (list.nextOccurrenceId===null?list.items.every(i=>i.status==='SUBMITTED'||i.status==='MISSED'||i.status==='CANCELLED'||i.status==='FINISHED'):!!current&&current.status!=='SUBMITTED'&&current.status!=='MISSED'&&current.status!=='CANCELLED'&&current.status!=='FINISHED')&&
  list.items.every(i=>!(i.status==='AVAILABLE'||i.status==='AVAILABLE_EARLY')||i.id===list.nextOccurrenceId)
}
export const occurrenceListSchema=z.strictObject({...commonList,items:z.array(occurrenceSchema).min(1).max(60)}).refine(validList)
export const psychOccurrenceListSchema=z.strictObject({...commonList,items:z.array(psychOccurrenceSchema).min(1).max(60)}).refine(validList)
const clientCurrent=z.strictObject({id:uuid,status:z.enum(['NOT_YET_OPEN','AVAILABLE_EARLY','AVAILABLE']),plannedDate:civil,opensOn:civil,submittedAt:z.null(),completedOn:z.null()}).refine(i=>i.opensOn<=i.plannedDate)
const clientSubmitted=z.strictObject({id:uuid,status:z.literal('SUBMITTED'),plannedDate:z.null(),opensOn:z.null(),submittedAt:z.iso.datetime(),completedOn:civil})
export const clientOccurrenceSchema=z.union([clientCurrent,clientSubmitted])
export const clientOccurrenceListSchema=z.strictObject({items:z.array(clientOccurrenceSchema).max(60),nextOccurrenceId:uuid.nullable()}).refine(v=>new Set(v.items.map(i=>i.id)).size===v.items.length&&v.items.filter(i=>i.status!=='SUBMITTED').length===(v.nextOccurrenceId===null?0:1)&&v.items.every(i=>i.status==='SUBMITTED'||i.id===v.nextOccurrenceId)&&!v.items.some(i=>i.status==='SUBMITTED'&&i.id===v.nextOccurrenceId))
export const occurrenceDetailSchema=clientCurrent.safeExtend({content:builtInAssignmentContentSchema}).refine(i=>i.status==='AVAILABLE'||i.status==='AVAILABLE_EARLY')
export const occurrenceDecisionInputSchema=z.discriminatedUnion('kind',[
 z.strictObject({expectedRevision:revision,clientRequestId:uuid,kind:z.literal('CANCEL')}),
 z.strictObject({expectedRevision:revision,clientRequestId:uuid,kind:z.literal('TRANSFER'),plannedDate:civil}),
])
export type OccurrenceDecisionInput=z.infer<typeof occurrenceDecisionInputSchema>
export type Occurrence=z.infer<typeof occurrenceSchema>
export type PsychOccurrence=z.infer<typeof psychOccurrenceSchema>
export type OccurrenceList=z.infer<typeof occurrenceListSchema>
export type PsychOccurrenceList=z.infer<typeof psychOccurrenceListSchema>
export type OccurrenceDetail=z.infer<typeof occurrenceDetailSchema>
export type OccurrenceRef={occurrenceId:string;slotNo:number}
export type ClientOccurrenceRef={occurrenceId:string}
export type ClientOccurrence=z.infer<typeof clientOccurrenceSchema>
export type ClientOccurrenceList=z.infer<typeof clientOccurrenceListSchema>
