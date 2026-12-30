import assert from 'node:assert/strict'
import {test} from 'node:test'
import {fromBuffer} from 'yauzl'
import {ZipFile} from 'yazl'
import {createWorkbook,parseWorkbook,maxXlsxBytes} from '../src/modules/test-history/import.workbook.js'
const resultPart='xl/worksheets/sheet1.xml',refPart='xl/worksheets/sheet2.xml'
async function unpack(buffer:Buffer){
  const parts=new Map<string,string>()
  await new Promise<void>((resolve,reject)=>fromBuffer(buffer,{lazyEntries:true},(error,zip)=>{
    if(error||!zip){reject(error);return}
    zip.on('error',reject);zip.on('end',resolve)
    zip.on('entry',entry=>zip.openReadStream(entry,(error,stream)=>{
      if(error||!stream){reject(error);return}
      const chunks:Buffer[]=[];stream.on('error',reject);stream.on('data',chunk=>chunks.push(chunk));stream.on('end',()=>{parts.set(entry.fileName,Buffer.concat(chunks).toString('utf8'));zip.readEntry()})
    }))
    zip.readEntry()
  }))
  return parts
}
async function pack(parts:Map<string,string>,compress=true){
  const zip=new ZipFile(),chunks:Buffer[]=[]
  for(const [name,value] of parts)zip.addBuffer(Buffer.from(value),name,{compress})
  return new Promise<Buffer>((resolve,reject)=>{zip.outputStream.on('error',reject);zip.outputStream.on('data',chunk=>chunks.push(chunk));zip.outputStream.on('end',()=>resolve(Buffer.concat(chunks)));zip.end()})
}
async function fixture(){return unpack(await createWorkbook([['Safe reference','<literal>&','0.00'],['=not a formula']]))}
function row(part:string,cells:string,number=2){return part.replace('</sheetData>','<row r="'+number+'">'+cells+'</row></sheetData>')}
test('generated template is literal and valid; stored and deflated uploads preserve numeric zero and blanks',async()=>{
  const empty=await createWorkbook([['=literal']]);assert.deepEqual(await parseWorkbook(empty),[])
  const parts=await fixture()
  parts.set(resultPart,row(parts.get(resultPart)!, '<c r="A2" t="inlineStr"><is><t>EXTERNAL</t></is></c><c r="E2" t="inlineStr"><is><t>2020-01-01</t></is></c><c r="H2"><v>0</v></c><c r="I2"><v>-1.25</v></c>'))
  for(const deflate of [true,false]){
    const [parsed]=await parseWorkbook(await pack(parts,deflate))
    assert.equal(parsed.source,'EXTERNAL');assert.equal(parsed.date,'2020-01-01')
    assert.deepEqual(parsed.scores,['0','-1.25',null,null,null,null,null,null,null,null])
  }
})
test('deny formulas, external relationships, DTD, unknown parts, hidden rows, extra columns and oversized archives',async()=>{
  const mutations:Array<(p:Map<string,string>)=>void>=[
    p=>p.set(resultPart,row(p.get(resultPart)!,'<c r="H2"><f>1+2</f><v>3</v></c>')),
    p=>p.set(refPart,row(p.get(refPart)!,'<c r="H3"><f>SUM(A1:A2)</f><v>4</v></c>',3)),
    p=>p.set(resultPart,'<!DOCTYPE worksheet [<!ENTITY x SYSTEM "https://example.invalid">]>'+p.get(resultPart)!),
    p=>p.set('xl/_rels/workbook.xml.rels',p.get('xl/_rels/workbook.xml.rels')!.replace('Target="worksheets/sheet1.xml"','Target="https://example.invalid" TargetMode="External"')),
    p=>p.set('xl/vbaProject.bin','synthetic'),
    p=>p.set(resultPart,row(p.get(resultPart)!,'<c r="R2"><v>4</v></c>')),
    p=>p.set(resultPart,row(p.get(resultPart)!,'<c r="A52"><v>4</v></c>',52)),
    p=>p.set(resultPart,row(p.get(resultPart)!,'<c r="E2" t="n"><v>2001-01-01</v></c>')),
    p=>p.set(resultPart,row(p.get(resultPart)!,'<c r="E2" t="n"><v>44197</v></c>')),
    p=>p.set(resultPart,p.get(resultPart)!.replace('<row r="1">','<row r="1" hidden="1">')),
    p=>p.set(resultPart,p.get(resultPart)!.replace('source</t>','unknown</t>')),
    p=>p.set('xl/styles.xml','a'.repeat(2*1024*1024+1)),
  ]
  for(const mutate of mutations){const p=await fixture();mutate(p);await assert.rejects(parseWorkbook(await pack(p)),{message:'INVALID_WORKBOOK'})}
  await assert.rejects(parseWorkbook(Buffer.alloc(maxXlsxBytes+1)),{message:'INVALID_WORKBOOK'})
  const malformed=await createWorkbook([]);malformed[0]=0
  await assert.rejects(parseWorkbook(malformed),{message:'INVALID_WORKBOOK'})
})

test('worst-case long Unicode/control reference remains valid and truncates only whole versions',async()=>{
  const rows:string[][]=[['kind','versionId','title','versionNumber','position','fieldId / stageId','label','min','max']]
  const title='Я<&'.repeat(65)+'\u0001\n'
  for(const [kind,fields] of [['BUILT_IN',10],['EXTERNAL',10],['PROTOCOL',30]] as const)
    for(let version=0;version<50;version++)for(let position=1;position<=fields;position++)
      rows.push([kind,kind+'-'+version,title,'1',String(position),'id-'+position,title,'0.00','100.00'])
  rows.push(['Coverage all candidates'])
  const workbook=await createWorkbook(rows)
  assert.ok(workbook.length<=maxXlsxBytes)
  assert.deepEqual(await parseWorkbook(workbook),[])
  const decoded=(await unpack(workbook)).get(refPart)!
  assert.match(decoded,/Reference truncated by file-size limit/)
  assert.doesNotMatch(decoded,/\u0001/)
  // Each included version must include all its positional mapping rows.
  const counts=new Map<string,number>()
  for(const m of decoded.matchAll(/<t xml:space="preserve">((?:BUILT_IN|EXTERNAL|PROTOCOL)-\d+)<\/t>/g))counts.set(m[1],(counts.get(m[1])??0)+1)
  assert.ok(counts.size>0)
  for(const [version,count] of counts)assert.equal(count,version.startsWith('PROTOCOL')?30:10)
})

test('accept only exact OPC absolute aliases and empty definedNames wrapper from spreadsheet editors',async()=>{
  const p=await fixture()
  p.set('xl/_rels/workbook.xml.rels',p.get('xl/_rels/workbook.xml.rels')!.replaceAll('Target="worksheets/','Target="/xl/worksheets/'))
  p.set('xl/workbook.xml',p.get('xl/workbook.xml')!.replace('</workbook>','<definedNames/></workbook>'))
  assert.deepEqual(await parseWorkbook(await pack(p)),[])
  p.set('xl/workbook.xml',p.get('xl/workbook.xml')!.replace('<definedNames/>','<definedNames><definedName name="Bad">=1+2</definedName></definedNames>'))
  await assert.rejects(parseWorkbook(await pack(p)),{message:'INVALID_WORKBOOK'})
})

test('spreadsheet editor empty inlineStr cells in populated Reference are valid blanks, not mixed content',async()=>{
  const p=await unpack(await createWorkbook([['kind','versionId','title','versionNumber','position','fieldId / stageId','label','min','max'],
    ['PROTOCOL','version-one','Generic protocol','1','1','stage-one','Generic stage','','']]))
  const xml=p.get(refPart)!
  const saved=xml.replace(/<c r="([HI]2)" t="inlineStr"><is><t xml:space="preserve"><\/t><\/is><\/c>/g,'<c r="$1" t="inlineStr"></c>')
  assert.notEqual(saved,xml);p.set(refPart,saved)
  assert.deepEqual(await parseWorkbook(await pack(p)),[])
  p.set(refPart,saved.replace('<c r="H2" t="inlineStr"></c>','<c r="H2" t="inlineStr">unexpected</c>'))
  await assert.rejects(parseWorkbook(await pack(p)),{message:'INVALID_WORKBOOK'})
  p.set(refPart,saved.replace('<c r="H2" t="inlineStr"></c>','<c r="H2" t="inlineStr" hidden="1"></c>'))
  await assert.rejects(parseWorkbook(await pack(p)),{message:'INVALID_WORKBOOK'})
})
