import assert from 'node:assert/strict'
import {test,afterEach} from 'node:test'
import {randomUUID} from 'node:crypto'
import {importPreviewSchema,validExcelFile,XLSX_MIME,XLSX_MAX_BYTES,getImportTemplate,previewImportFile,previewImportEdits} from '../src/entities/result-import/index.ts'
import {editableRows,patchImportRow,patchScore,catalogForSource,fieldsForSourceVersion} from '../src/features/import-results/model/importDraft.ts'
import {ProtocolError} from '../src/shared/api/http.ts'
const id=()=>randomUUID()
const scope={actorId:id(),cardId:id()}
const raw={source:'EXTERNAL',versionId:id(),protocolVersionId:id(),stageId:id(),date:'2020-01-01',timeZone:'UTC',visibility:'OWNER_ONLY',scores:['0',null,...Array<null>(8).fill(null)]}
const normalized={source:'EXTERNAL',versionId:raw.versionId,protocolVersionId:raw.protocolVersionId,stageId:raw.stageId,date:raw.date,timeZone:raw.timeZone,visibility:raw.visibility,values:[{fieldId:id(),value:'0.00'},{fieldId:id(),value:null}]}
const row={rowNumber:2,input:raw,normalized,errors:[],warnings:[{code:'POSSIBLE_DUPLICATE',scope:'HISTORY'}]}
const invalid={rowNumber:4,input:{...raw,date:'invalid'},normalized:null,errors:[{field:'date',code:'INVALID_VALUE'}],warnings:[]}
const fixture={rows:[row,invalid],readyCount:1,errorCount:1,warningCount:1}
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