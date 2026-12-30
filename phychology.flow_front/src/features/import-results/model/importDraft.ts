import {ApiError} from '../../../shared/api/http.ts'
import {importConfirmSchema,type ImportPreview,type ImportRawInput,type ImportEditRow} from '../../../entities/result-import/model/schemas.ts'
export function editableRows(preview:ImportPreview):ImportEditRow[]{return preview.rows.map(r=>({rowNumber:r.rowNumber,...r.input,scores:[...r.input.scores]}))}
export function patchImportRow(rows:ImportEditRow[],number:number,patch:Partial<ImportRawInput>){
 return rows.map(row=>{
  if(row.rowNumber!==number)return row
  // Values belong to the exact selected immutable method version. Do not remap a previous vector.
  const changedSource=patch.source!==undefined&&patch.source!==row.source
  const changedVersion=patch.versionId!==undefined&&patch.versionId!==row.versionId
  const changedProtocol=patch.protocolVersionId!==undefined&&patch.protocolVersionId!==row.protocolVersionId
  return {...row,...patch,...(changedSource?{versionId:''}:{}),...(changedProtocol?{stageId:''}:{}),...(changedSource||changedVersion?{scores:Array<string|null>(10).fill(null)}:{})}
 })
}
export function patchScore(row:ImportEditRow,index:number,value:string|null):Partial<ImportRawInput>{
 return {scores:row.scores.map((score,i)=>i===index?value:score)}
}
export function catalogForSource<T extends {source:string}>(value:T|null,source:string):T|null{
 return value?.source===source?value:null
}
export function fieldsForSourceVersion<T extends {source:string;test:{versionId:string}}>(value:T|null,source:string,versionId:string):T|null{
 return value?.source===source&&value.test.versionId===versionId?value:null
}

export function readyToConfirm(preview:ImportPreview|null,rows:ImportEditRow[],dirty:boolean){
 return !dirty&&!!preview?.previewHash&&preview.rows.length>0&&preview.readyCount===preview.rows.length&&preview.errorCount===0&&preview.rows.length===rows.length&&preview.rows.every((r,i)=>r.rowNumber===rows[i].rowNumber&&Object.entries(r.input).every(([key,value])=>JSON.stringify(value)===JSON.stringify(rows[i][key as keyof ImportEditRow])))
}
export function freezeImportConfirmation(preview:ImportPreview|null,rows:ImportEditRow[],dirty:boolean,acknowledged:boolean,batchRequestId:string){
 if(!readyToConfirm(preview,rows,dirty)||!preview?.previewHash||preview.warningCount>0&&!acknowledged)return null
 const parsed=importConfirmSchema.safeParse({batchRequestId,expectedPreviewHash:preview.previewHash,acknowledgeDuplicates:preview.warningCount>0&&acknowledged,rows})
 return parsed.success?parsed.data:null
}
export type ImportCommitStage='preflight'|'confirm'|'postflight'
export function classifyImportCommitFailure(stage:ImportCommitStage,replay:boolean,error:unknown):'auth'|'stale'|'conflict'|'uncertain'{
 if(error instanceof ApiError&&(error.status===401||error.status===403||error.code==='SESSION_CHANGED'))return 'auth'
 // Only a response from the actual confirm call can prove the batch did not commit.
 if(stage!=='confirm'||!(error instanceof ApiError))return 'uncertain'
 if(error.status===409&&['IMPORT_PREVIEW_CHANGED','IMPORT_DUPLICATE_ACK_REQUIRED'].includes(error.code))return 'stale'
 if(error.status===409&&error.code==='IMPORT_BATCH_CONFLICT')return 'conflict'
 if(!replay&&(error.status===400||error.status===422))return 'stale'
 return 'uncertain'
}