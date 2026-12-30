import {z} from 'zod'
import {manualDecimal} from '../../manual-results/model/schemas.ts'
export const XLSX_MIME='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
export const XLSX_MAX_BYTES=1024*1024
export const IMPORT_MAX_ROWS=50
const rawText=z.string().max(128).refine(v=>[...v].every(ch=>{const n=ch.charCodeAt(0);return n>31&&(n<127||n>159)}))
const id=z.uuid()
const rowNumber=z.int().min(2).max(51)
const hash=z.string().regex(/^[0-9a-f]{64}$/)
const source=z.enum(['BUILT_IN','EXTERNAL'])
const visibility=z.enum(['OWNER_ONLY','CLIENT_VISIBLE'])
export const importRawInput=z.strictObject({source:rawText,versionId:rawText,protocolVersionId:rawText,stageId:rawText,date:rawText,timeZone:rawText,visibility:rawText,scores:z.array(rawText.nullable()).length(10)})
export const importEditRow=importRawInput.extend({rowNumber})
export const importEditSchema=z.strictObject({rows:z.array(importEditRow).min(1).max(IMPORT_MAX_ROWS).refine(rows=>new Set(rows.map(r=>r.rowNumber)).size===rows.length)})
const normalized=z.strictObject({source,versionId:id,protocolVersionId:id,stageId:id,date:z.iso.date(),timeZone:z.string().min(1).max(128),visibility,values:z.array(z.strictObject({fieldId:id,value:manualDecimal.nullable()})).min(1).max(10).refine(v=>new Set(v.map(x=>x.fieldId)).size===v.length)})
const field=z.enum(['source','versionId','protocolVersionId','stageId','date','timeZone','visibility','score1','score2','score3','score4','score5','score6','score7','score8','score9','score10'])
const issue=z.strictObject({field,code:z.enum(['INVALID_VALUE','NOT_FOUND','OUT_OF_RANGE','EXTRA_SCORE'])})
const warning=z.strictObject({code:z.literal('POSSIBLE_DUPLICATE'),scope:z.enum(['WORKBOOK','HISTORY'])})
const previewRow=z.strictObject({rowNumber,input:importRawInput,normalized:normalized.nullable(),errors:z.array(issue).max(30),warnings:z.array(warning).max(2)})
export const importPreviewSchema=z.strictObject({rows:z.array(previewRow).max(IMPORT_MAX_ROWS),previewHash:hash.nullable(),readyCount:z.int().nonnegative(),errorCount:z.int().nonnegative(),warningCount:z.int().nonnegative()}).refine(p=>(p.previewHash!==null)===(p.rows.length>0&&p.errorCount===0)&&new Set(p.rows.map(r=>r.rowNumber)).size===p.rows.length&&p.rows.every((r,i)=>(r.errors.length===0)===!!r.normalized&&(!r.normalized||(r.normalized.source===r.input.source&&r.normalized.visibility===r.input.visibility&&r.normalized.date===r.input.date&&r.normalized.versionId.toLowerCase()===r.input.versionId.toLowerCase()&&r.normalized.protocolVersionId.toLowerCase()===r.input.protocolVersionId.toLowerCase()&&r.normalized.stageId.toLowerCase()===r.input.stageId.toLowerCase()))&&(i===0||p.rows[i-1].rowNumber<r.rowNumber))&&p.readyCount===p.rows.filter(r=>r.errors.length===0).length&&p.errorCount===p.rows.length-p.readyCount&&p.warningCount===p.rows.filter(r=>r.warnings.length>0).length)
export type ImportRawInput=z.infer<typeof importRawInput>
export type ImportEditRow=z.infer<typeof importEditRow>
export type ImportPreview=z.infer<typeof importPreviewSchema>
export type ImportPreviewRow=ImportPreview['rows'][number]
export type ImportScope={actorId:string;cardId:string}
export function validExcelFile(file:{name:string;size:number;type:string}){
 return file.name.toLowerCase().endsWith('.xlsx')&&file.size>0&&file.size<=XLSX_MAX_BYTES&&(file.type===''||file.type===XLSX_MIME||file.type==='application/octet-stream')
}
export const importConfirmSchema=importEditSchema.extend({batchRequestId:id,expectedPreviewHash:hash,acknowledgeDuplicates:z.boolean()})
const receiptRow=z.strictObject({rowNumber,source:z.enum(['MANUAL_HISTORY','EXTERNAL_HISTORY']),recordId:id})
export const importReceiptSchema=z.strictObject({batchId:id,insertedCount:z.int().min(1).max(IMPORT_MAX_ROWS),records:z.array(receiptRow).min(1).max(IMPORT_MAX_ROWS)}).refine(r=>r.insertedCount===r.records.length&&new Set(r.records.map(item=>item.rowNumber)).size===r.records.length&&new Set(r.records.map(item=>item.source+':'+item.recordId)).size===r.records.length)
export type ImportConfirm=z.infer<typeof importConfirmSchema>
export type ImportReceipt=z.infer<typeof importReceiptSchema>
