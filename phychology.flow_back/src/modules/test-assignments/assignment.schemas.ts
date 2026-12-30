import {z} from 'zod'
import {openingWindow} from '../therapy-domain/series-schedule.js'
import {externalHttpsUrl} from '../test-templates/test-template.schemas.js'

export const assignmentId=z.uuid().transform(id=>id.toLowerCase())
export const assignmentPage=z.strictObject({page:z.number().int().min(1).max(10000),limit:z.number().int().min(1).max(50)})
function zone(value:string):string|null {
  if(value!=='UTC'&&!/^[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+){1,3}$/.test(value))return null
  try{return new Intl.DateTimeFormat('en-US',{timeZone:value}).resolvedOptions().timeZone??null}catch{return null}
}
const schedule=z.strictObject({mode:z.literal('single'),total:z.literal(1),
  firstDate:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  timeZone:z.string().max(128).refine(value=>zone(value)!==null).transform(value=>zone(value)!),
  earlyOpeningDays:z.number().int().min(0).max(30),
}).refine(value=>{try{openingWindow(value.firstDate,value.earlyOpeningDays);return true}catch{return false}})
const text=(max:number)=>z.string().max(max).refine(value=>!/[\u0000-\u001f\u007f-\u009f]/.test(value))
const source=z.discriminatedUnion('kind',[
  z.strictObject({kind:z.literal('BUILT_IN'),versionId:assignmentId,resultVisibility:z.enum(['FULL','AFTER_REVIEW'])}),
  z.strictObject({kind:z.literal('EXTERNAL'),title:text(200).trim().min(1),
    url:z.string().max(2048).refine(value=>externalHttpsUrl(value)!==null).transform(value=>externalHttpsUrl(value)!),
    sourceNote:text(500).default(''),
  }),
])
export const assignmentCreate=z.strictObject({clientRequestId:assignmentId,schedule,source})
export type AssignmentInput=z.output<typeof assignmentCreate>
export type AssignmentPage=z.output<typeof assignmentPage>