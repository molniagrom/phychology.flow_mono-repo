import type {ImportPreview,ImportRawInput,ImportEditRow} from '../../../entities/result-import/model/schemas.ts'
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
