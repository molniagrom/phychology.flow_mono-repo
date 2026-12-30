import {z} from 'zod'
import {builtInAssignmentContentSchema} from '../../assignment/index.ts'
const uuid=z.uuid(),civil=z.iso.date().refine(s=>!s.startsWith('0000-'))
const occurrenceBase=z.strictObject({
 id:uuid,slotNo:z.int().min(1).max(60),plannedDate:civil,opensOn:civil,
 status:z.enum(['NOT_YET_OPEN','AVAILABLE_EARLY','AVAILABLE','MISSED','SUBMITTED']),
 submittedAt:z.iso.datetime().nullable(),completedOn:civil.nullable(),
})
export const occurrenceSchema=occurrenceBase.refine(item=>item.opensOn<=item.plannedDate&&(item.status==='SUBMITTED'?item.submittedAt!==null&&item.completedOn!==null:item.submittedAt===null&&item.completedOn===null))
export const occurrenceListSchema=z.strictObject({items:z.array(occurrenceSchema).min(1).max(60),completed:z.int().min(0).max(60),total:z.int().min(2).max(60),nextOccurrenceId:uuid.nullable()})
 .refine(list=>{
  const current=list.items.find(item=>item.id===list.nextOccurrenceId)
  return list.items.length<=list.total&&list.completed===list.items.filter(i=>i.status==='SUBMITTED').length&&new Set(list.items.map(i=>i.id)).size===list.items.length&&
   list.items.every((i,index)=>i.slotNo===index+1)&&
   (list.nextOccurrenceId===null?list.items.every(i=>i.status==='SUBMITTED'||i.status==='MISSED'):!!current&&current.status!=='SUBMITTED'&&current.status!=='MISSED')&&
   list.items.every(i=>!(i.status==='AVAILABLE'||i.status==='AVAILABLE_EARLY')||i.id===list.nextOccurrenceId)
 })
export const occurrenceDetailSchema=occurrenceBase.extend({content:builtInAssignmentContentSchema}).refine(item=>(item.status==='AVAILABLE'||item.status==='AVAILABLE_EARLY')&&item.submittedAt===null&&item.completedOn===null&&item.opensOn<=item.plannedDate)
export type Occurrence=z.infer<typeof occurrenceSchema>
export type OccurrenceList=z.infer<typeof occurrenceListSchema>
export type OccurrenceDetail=z.infer<typeof occurrenceDetailSchema>
export type OccurrenceRef={occurrenceId:string;slotNo:number}
