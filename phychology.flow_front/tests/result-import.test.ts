import assert from 'node:assert/strict'
import {test,afterEach} from 'node:test'
import {randomUUID} from 'node:crypto'
import {importPreviewSchema,validExcelFile,XLSX_MIME,XLSX_MAX_BYTES,getImportTemplate,previewImportFile,previewImportEdits,confirmImport,importReceiptSchema} from '../src/entities/result-import/index.ts'
import {editableRows,patchImportRow,patchScore,catalogForSource,fieldsForSourceVersion,readyToConfirm,freezeImportConfirmation,classifyImportCommitFailure} from '../src/features/import-results/model/importDraft.ts'
import {ApiError,ProtocolError} from '../src/shared/api/http.ts'
const id=()=>randomUUID()
const scope={actorId:id(),cardId:id()}
const raw={source:'EXTERNAL',versionId:id(),protocolVersionId:id(),stageId:id(),date:'2020-01-01',timeZone:'UTC',visibility:'OWNER_ONLY',scores:['0',null,...Array<null>(8).fill(null)]}
const normalized={source:'EXTERNAL',versionId:raw.versionId,protocolVersionId:raw.protocolVersionId,stageId:raw.stageId,date:raw.date,timeZone:raw.timeZone,visibility:raw.visibility,values:[{fieldId:id(),value:'0.00'},{fieldId:id(),value:null}]}
const row={rowNumber:2,input:raw,normalized,errors:[],warnings:[{code:'POSSIBLE_DUPLICATE',scope:'HISTORY'}]}
const invalid={rowNumber:4,input:{...raw,date:'invalid'},normalized:null,errors:[{field:'date',code:'INVALID_VALUE'}],warnings:[]}
const fixture={rows:[row,invalid],previewHash:null,readyCount:1,errorCount:1,warningCount:1}
const fetchBefore=globalThis.fetch
afterEach(()=>{globalThis.fetch=fetchBefore})
test('Excel preview strict bounded types, zero versus absent, row original indices and counts',()=>{
 assert.equal(importPreviewSchema.safeParse(fixture).success,true)
 for(const invalidPreview of [{...fixture,errorCount:0},{...fixture,rows:[row,row]},{...fixture,rows:[{...row,rowNumber:52},invalid]},{...fixture,rows:[{...row,normalized:{...normalized,recordId:id()}},invalid]},{...fixture,rows:[{...row,warnings:[{code:'OTHER',scope:'HISTORY'}]},invalid]}])assert.equal(importPreviewSchema.safeParse(invalidPreview).success,false)
 assert.equal(validExcelFile({name:'fixture.XLSX',size:512,type:''}),true)
 assert.equal(validExcelFile({name:'fixture.xlsx',size:XLSX_MAX_BYTES+1,type:XLSX_MIME}),false)
 assert.equal(validExcelFile({name:'fixture.xlsm',size:512,type:XLSX_MIME}),false)
})
test('row edits preserve other rows and reset only incompatible IDs and score vector',()=>{
 const rows=editableRows(importPreviewSchema.parse(fixture))
 const prior=patchImportRow(rows,4,{date:'2020-01-01'})
 assert.deepEqual(prior[0],rows[0]);assert.equal(prior[1].rowNumber,4)
 const score=patchImportRow(rows,2,patchScore(rows[0],0,'-2.50'))
 assert.equal(score[0].scores[0],'-2.50');assert.equal(score[0].scores[1],null)
 const protocol=patchImportRow(rows,2,{protocolVersionId:id()})
 assert.equal(protocol[0].stageId,'');assert.deepEqual(protocol[0].scores,rows[0].scores)
 const method=patchImportRow(rows,2,{versionId:id()})
 assert.equal(method[0].scores.every(v=>v===null),true);assert.deepEqual(method[1],rows[1])
})
test('Excel template and preview endpoints scoped to card and actor, raw file and edit only',async()=>{
 const file=new File([new Uint8Array([80,75,3,4])],'fixture.xlsx',{type:XLSX_MIME})
 const rows=editableRows(importPreviewSchema.parse(fixture)),paths:string[]=[]
 globalThis.fetch=async(url,init)=>{
  paths.push(String(url));assert.match(String(url),new RegExp('/psychologist/client-cards/'+scope.cardId+'/results/import/'))
  assert.equal(new Headers(init?.headers).get('X-Expected-Psychologist-Id'),scope.actorId)
  assert.equal(init?.cache,'no-store');assert.equal(init?.redirect,'error');assert.equal(init?.referrerPolicy,'no-referrer')
  if(String(url).endsWith('/template'))return new Response(file,{headers:{'Content-Type':XLSX_MIME}})
  if(String(url).endsWith('/preview-file')){assert.equal(init?.body,file);assert.equal(new Headers(init?.headers).get('Content-Type'),XLSX_MIME)}
  else{assert.match(String(url),/\/preview$/);assert.deepEqual(JSON.parse(String(init?.body)),{rows})}
  return new Response(JSON.stringify(fixture))
 }
 assert.equal((await getImportTemplate(scope)).size,4)
 assert.equal((await previewImportFile(scope,file)).rows.length,2)
 assert.equal((await previewImportEdits(scope,rows)).readyCount,1)
 assert.equal(paths.length,3)
 globalThis.fetch=async()=>new Response(JSON.stringify({...fixture,rows:[{...row,input:{...raw,date:'2021-01-01'}},invalid]}))
 await assert.rejects(previewImportEdits(scope,rows),ProtocolError)
})
test('old source metadata cannot populate another source even if immutable IDs collide',()=>{
 const shared=id(),old={source:'BUILT_IN',test:{versionId:shared},fields:[{id:id()}]}
 assert.equal(fieldsForSourceVersion(old,'EXTERNAL',shared),null)
 assert.equal(fieldsForSourceVersion(old,'BUILT_IN',id()),null)
 assert.equal(fieldsForSourceVersion(old,'BUILT_IN',shared),old)
 assert.equal(catalogForSource({source:'BUILT_IN',items:[{versionId:shared}]},'EXTERNAL'),null)
})
test('confirmation requires complete current preview hash, explicit duplicate acknowledgement, frozen raw rows',()=>{
 const valid=importPreviewSchema.parse({rows:[row],previewHash:'a'.repeat(64),readyCount:1,errorCount:0,warningCount:1})
 const rows=editableRows(valid),requestId=id()
 assert.equal(readyToConfirm(valid,rows,false),true)
 assert.equal(readyToConfirm(valid,rows,true),false)
 assert.equal(readyToConfirm(valid,patchImportRow(rows,2,{date:'2021-01-01'}),false),false)
 assert.equal(freezeImportConfirmation(valid,rows,false,false,requestId),null)
 assert.equal(importPreviewSchema.safeParse({...valid,previewHash:null}).success,false)
 assert.equal(importPreviewSchema.safeParse({...fixture,previewHash:'a'.repeat(64)}).success,false)
 const frozen=freezeImportConfirmation(valid,rows,false,true,requestId)!
 assert.deepEqual(frozen,{rows,batchRequestId:requestId,expectedPreviewHash:'a'.repeat(64),acknowledgeDuplicates:true})
 rows[0].scores[0]='5'
 assert.equal(frozen.rows[0].scores[0],'0')
})
test('confirm import API requires exact card and actor, sends same frozen request and strict receipt identity',async()=>{
 const valid=importPreviewSchema.parse({rows:[row],previewHash:'a'.repeat(64),readyCount:1,errorCount:0,warningCount:1})
 const frozen=freezeImportConfirmation(valid,editableRows(valid),false,true,id())!
 const receipt={batchId:id(),insertedCount:1,records:[{rowNumber:2,source:'EXTERNAL_HISTORY',recordId:id()}]}
 let count=0
 globalThis.fetch=async(url,init)=>{
  assert.match(String(url),new RegExp('/client-cards/'+scope.cardId+'/results/import/confirm$'))
  assert.equal(new Headers(init?.headers).get('X-Expected-Psychologist-Id'),scope.actorId)
  assert.equal(init?.method,'POST');assert.equal(init?.cache,'no-store');assert.deepEqual(JSON.parse(String(init?.body)),frozen);count++
  return new Response(JSON.stringify(receipt),{status:count===1?201:200})
 }
 assert.deepEqual(await confirmImport(scope,frozen),receipt);assert.deepEqual(await confirmImport(scope,frozen),receipt)
 assert.equal(count,2)
 assert.equal(importReceiptSchema.safeParse({...receipt,insertedCount:2}).success,false)
 globalThis.fetch=async()=>new Response(JSON.stringify({...receipt,records:[{...receipt.records[0],source:'MANUAL_HISTORY'}]}))
 await assert.rejects(confirmImport(scope,frozen),ProtocolError)
})

test('post-confirm session/card validation failures preserve frozen key even with generic invalid or stale codes',()=>{
 for(const stage of ['preflight','postflight'] as const){
  for(const status of [400,422,429,500])assert.equal(classifyImportCommitFailure(stage,false,new ApiError(status,'HTTP_ERROR')),'uncertain')
  assert.equal(classifyImportCommitFailure(stage,false,new ApiError(409,'IMPORT_PREVIEW_CHANGED')),'uncertain')
  assert.equal(classifyImportCommitFailure(stage,true,new ApiError(422,'INVALID')),'uncertain')
 }
 assert.equal(classifyImportCommitFailure('confirm',false,new ApiError(422,'INVALID')),'stale')
 assert.equal(classifyImportCommitFailure('confirm',true,new ApiError(422,'INVALID')),'uncertain')
 assert.equal(classifyImportCommitFailure('confirm',true,new ApiError(409,'IMPORT_PREVIEW_CHANGED')),'stale')
 assert.equal(classifyImportCommitFailure('postflight',false,new ApiError(401,'SESSION_CHANGED')),'auth')
 assert.equal(classifyImportCommitFailure('postflight',false,new ProtocolError()),'uncertain')
})