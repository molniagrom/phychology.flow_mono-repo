import type {HistoryFields,HistoricalInput,ExternalHistoricalInput} from '../../../entities/manual-results/index.ts'
import type {ExternalMethod} from '../../../entities/external-method/model/schemas.ts'
import {manualInputSchema,externalHistoricalInputSchema} from '../../../entities/manual-results/index.ts'
export type ScoreEntry={raw:string;missing:boolean}
export function canonicalManualDecimal(raw:string){
 const match=/^(-?)(\d{1,10})(?:[.,](\d{1,2}))?$/.exec(raw)
 if(!match)return null
 const sign=match[1],whole=BigInt(match[2]),fraction=(match[3]??'').padEnd(2,'0')
 return (sign&&!(whole===0n&&fraction==='00')?'-':'')+whole.toString()+'.'+fraction
}
export function manualScores(fields:HistoryFields,entries:Record<string,ScoreEntry>){
 const scores:HistoricalInput['scales']=[]
 for(const scale of fields.scales){
  const entry=entries[scale.scaleId]
  if(!entry)return null
  if(entry.missing){scores.push({scaleId:scale.scaleId,value:null});continue}
  const value=canonicalManualDecimal(entry.raw)
  if(value===null||Number(value)<Number(scale.min)||Number(value)>Number(scale.max))return null
  scores.push({scaleId:scale.scaleId,value})
 }
 return scores
}
export function historicalPayload(base:Omit<HistoricalInput,'scales'>,fields:HistoryFields,entries:Record<string,ScoreEntry>){
 const scales=manualScores(fields,entries)
 if(!scales)return null
 const parsed=manualInputSchema.safeParse({...base,scales})
 return parsed.success?parsed.data:null
}
export function externalHistoricalPayload(base:Omit<ExternalHistoricalInput,'values'>,method:ExternalMethod,entries:Record<string,ScoreEntry>){
 if(method.versionId!==base.methodVersionId)return null
 const values:ExternalHistoricalInput['values']=[]
 for(const field of method.fields){
  const entry=entries[field.id]
  if(!entry)return null
  if(entry.missing){values.push({fieldId:field.id,value:null});continue}
  const value=canonicalManualDecimal(entry.raw)
  if(value===null||Number(value)<Number(field.min)||Number(value)>Number(field.max))return null
  values.push({fieldId:field.id,value})
 }
 const parsed=externalHistoricalInputSchema.safeParse({...base,values})
 return parsed.success?parsed.data:null
}
