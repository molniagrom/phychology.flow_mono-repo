import {announcePsychologistLock} from '../../../shared/api/psychologistLockNotice.ts'
import {z} from 'zod'
import {ApiError,ProtocolError,request} from '../../../shared/api/http.ts'
import {decode} from '../../../shared/api/validation.ts'
import {importEditSchema,importPreviewSchema,importConfirmSchema,importReceiptSchema,type ImportConfirm,validExcelFile,XLSX_MAX_BYTES,XLSX_MIME,type ImportScope,type ImportEditRow} from '../model/schemas.ts'
const id=z.uuid()
const baseUrl=(import.meta.env?.VITE_API_BASE_URL||'/api/v1').replace(/\/$/,'')
const path=(scope:ImportScope)=>'/psychologist/client-cards/'+id.parse(scope.cardId)+'/results/import'
const options=(scope:ImportScope,signal?:AbortSignal)=>({headers:{'X-Expected-Psychologist-Id':id.parse(scope.actorId)},signal,redirect:'error' as const,referrerPolicy:'no-referrer' as const})
async function binaryError(response:Response):Promise<never>{
 let code='HTTP_ERROR'
 try{const json:unknown=await response.json();const x=z.object({error:z.object({code:z.string().max(100)})}).safeParse(json);if(x.success)code=x.data.error.code}catch{/* no private content retained */}
 announcePsychologistLock('/psychologist/client-cards',response.status,code)
 throw new ApiError(response.status,code)
}
export async function getImportTemplate(scope:ImportScope,signal?:AbortSignal){
 const response=await fetch(baseUrl+path(scope)+'/template',{...options(scope,signal),credentials:'include',cache:'no-store',headers:{...options(scope,signal).headers,Accept:XLSX_MIME}})
 if(!response.ok)return binaryError(response)
 if(response.headers.get('content-type')?.split(';')[0]!==XLSX_MIME)throw new ProtocolError()
 const blob=await response.blob()
 if(blob.size<4||blob.size>XLSX_MAX_BYTES)throw new ProtocolError()
 const signature=new Uint8Array(await blob.slice(0,4).arrayBuffer())
 if(signature[0]!==0x50||signature[1]!==0x4b||signature[2]!==3||signature[3]!==4)throw new ProtocolError()
 return blob
}
export async function previewImportFile(scope:ImportScope,file:File,signal?:AbortSignal){
 if(!validExcelFile(file))throw new ProtocolError()
 const response=await fetch(baseUrl+path(scope)+'/preview-file',{...options(scope,signal),credentials:'include',cache:'no-store',method:'POST',headers:{...options(scope,signal).headers,Accept:'application/json','Content-Type':XLSX_MIME},body:file})
 if(!response.ok)return binaryError(response)
 return decode(importPreviewSchema,await response.json())
}
export async function previewImportEdits(scope:ImportScope,rows:ImportEditRow[],signal?:AbortSignal){
 const body=importEditSchema.parse({rows})
 const result=decode(importPreviewSchema,await request(path(scope)+'/preview',{...options(scope,signal),method:'POST',body:JSON.stringify(body)}))
 // The server must preserve the original row identity and full editable row population.
 if(result.rows.length!==body.rows.length||result.rows.some((r,i)=>r.rowNumber!==body.rows[i].rowNumber||Object.entries(r.input).some(([key,value])=>JSON.stringify(value)!==JSON.stringify(body.rows[i][key as keyof ImportEditRow]))))throw new ProtocolError()
 return result
}
export async function confirmImport(scope:ImportScope,input:ImportConfirm,signal?:AbortSignal){
 const body=importConfirmSchema.parse(input)
 const receipt=decode(importReceiptSchema,await request(path(scope)+'/confirm',{...options(scope,signal),method:'POST',body:JSON.stringify(body)}))
 if(receipt.insertedCount!==body.rows.length||receipt.records.some(r=>!body.rows.some(row=>row.rowNumber===r.rowNumber&&((row.source==='BUILT_IN'&&r.source==='MANUAL_HISTORY')||(row.source==='EXTERNAL'&&r.source==='EXTERNAL_HISTORY')))))throw new ProtocolError()
 return receipt
}
