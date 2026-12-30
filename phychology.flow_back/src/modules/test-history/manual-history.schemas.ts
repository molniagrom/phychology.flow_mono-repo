import {z} from 'zod'
import {addCalendarDays} from '../therapy-domain/series-schedule.js'
import {assignmentId} from '../test-assignments/assignment.schemas.js'
export const civilDate=z.string().refine(value=>{try{return addCalendarDays(value,0)===value}catch{return false}})
export const canonicalZone=z.string().max(128).transform(value=>{
  if(value!=='UTC'&&!/^[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+){1,3}$/.test(value))return ''
  try{return new Intl.DateTimeFormat('en-US',{timeZone:value}).resolvedOptions().timeZone??''}catch{return ''}
}).pipe(z.string().min(1))
const value=z.string().regex(/^-?(?:0|[1-9]\d{0,9})\.\d{2}$/).refine(v=>v!=='-0.00')
export const historicalCreate=z.strictObject({
  clientRequestId:assignmentId,testVersionId:assignmentId,protocolVersionId:assignmentId,stageId:assignmentId,
  date:civilDate,timeZone:canonicalZone,visibility:z.enum(['OWNER_ONLY','CLIENT_VISIBLE']),
  scales:z.array(z.strictObject({scaleId:assignmentId,value:value.nullable()})).min(1).max(10)
    .refine(items=>new Set(items.map(item=>item.scaleId)).size===items.length),
})
export const historicalRelease=z.strictObject({})
export type HistoricalCreate=z.output<typeof historicalCreate>