import {crc32} from 'node:zlib'
import {SaxesParser,type SaxesTagNS} from 'saxes'
import {fromBuffer,type ZipFile,type Entry} from 'yauzl'
import {ZipFile as Writer} from 'yazl'
import {importHeaders,importPreview,type ImportRow} from './import.schemas.js'

export const xlsxMime='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
export const maxXlsxBytes=1024*1024
const maxInflated=4*1024*1024,maxEntry=2*1024*1024
const spreadsheet='http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const packageRel='http://schemas.openxmlformats.org/package/2006/relationships'
const contentTypes='http://schemas.openxmlformats.org/package/2006/content-types'
const allowed=new Set(['[Content_Types].xml','_rels/.rels','xl/workbook.xml','xl/_rels/workbook.xml.rels',
  'xl/worksheets/sheet1.xml','xl/worksheets/sheet2.xml','xl/sharedStrings.xml','xl/styles.xml','xl/theme/theme1.xml','docProps/core.xml','docProps/app.xml'])
const required=['[Content_Types].xml','_rels/.rels','xl/workbook.xml','xl/_rels/workbook.xml.rels','xl/worksheets/sheet1.xml','xl/worksheets/sheet2.xml']
export class WorkbookError extends Error{constructor(){super('INVALID_WORKBOOK')}}
function check(condition:unknown):asserts condition{if(!condition)throw new WorkbookError()}
function extras(buffer:Buffer){
  for(let i=0;i<buffer.length;){
    check(i+4<=buffer.length)
    const id=buffer.readUInt16LE(i),length=buffer.readUInt16LE(i+2)
    check([0x000a,0x5455,0x7875,0x0000].includes(id)&&i+4+length<=buffer.length)
    i+=4+length
  }
}
function locateCentral(buffer:Buffer){
  // Exact EOCD without comments or multipart/ZIP64, no appended payload.
  const end=buffer.length-22
  check(end>=0&&buffer.readUInt32LE(end)===0x06054b50&&buffer.readUInt16LE(end+4)===0&&buffer.readUInt16LE(end+6)===0&&buffer.readUInt16LE(end+20)===0)
  const count=buffer.readUInt16LE(end+10),start=buffer.readUInt32LE(end+16)
  check(count===buffer.readUInt16LE(end+8)&&count>=6&&count<=allowed.size&&start+buffer.readUInt32LE(end+12)===end)
  return {count,start,end}
}
function validateCentral(buffer:Buffer,start:number,end:number,count:number){
  const metadata=new Map<string,{flags:number;method:number;crc:number;compressed:number;inflated:number;offset:number}>()
  let i=start
  for(let index=0;index<count;index++){
    check(i+46<=end&&buffer.readUInt32LE(i)===0x02014b50)
    const flags=buffer.readUInt16LE(i+8),method=buffer.readUInt16LE(i+10),crc=buffer.readUInt32LE(i+16),compressed=buffer.readUInt32LE(i+20),inflated=buffer.readUInt32LE(i+24),
      nameLength=buffer.readUInt16LE(i+28),extraLength=buffer.readUInt16LE(i+30),commentLength=buffer.readUInt16LE(i+32),offset=buffer.readUInt32LE(i+42)
    check((flags&~0x080e)===0&&(method===0||method===8)&&buffer.readUInt16LE(i+34)===0&&commentLength===0&&i+46+nameLength+extraLength<=end)
    const name=buffer.subarray(i+46,i+46+nameLength).toString('utf8')
    check(allowed.has(name)&&!metadata.has(name)&&inflated<=maxEntry&&compressed<=maxXlsxBytes&&inflated<=Math.max(65536,compressed*200))
    extras(buffer.subarray(i+46+nameLength,i+46+nameLength+extraLength))
    metadata.set(name,{flags,method,crc,compressed,inflated,offset})
    i+=46+nameLength+extraLength
  }
  check(i===end&&required.every(name=>metadata.has(name)))
  const ranges:{start:number;end:number}[]=[]
  for(const [name,e] of metadata){
    const j=e.offset
    check(j+30<=start&&buffer.readUInt32LE(j)===0x04034b50&&buffer.readUInt16LE(j+6)===e.flags&&buffer.readUInt16LE(j+8)===e.method)
    const n=buffer.readUInt16LE(j+26),x=buffer.readUInt16LE(j+28),data=j+30+n+x
    check(data+e.compressed<=start&&buffer.subarray(j+30,j+30+n).equals(Buffer.from(name)))
    extras(buffer.subarray(j+30+n,data))
    let last=data+e.compressed
    if(e.flags&8){
      check(last+12<=start)
      if(buffer.readUInt32LE(last)===0x08074b50)last+=4
      check(last+12<=start&&buffer.readUInt32LE(last)===e.crc&&buffer.readUInt32LE(last+4)===e.compressed&&buffer.readUInt32LE(last+8)===e.inflated)
      check([0,e.crc].includes(buffer.readUInt32LE(j+14))&&[0,e.compressed].includes(buffer.readUInt32LE(j+18))&&[0,e.inflated].includes(buffer.readUInt32LE(j+22)))
      last+=12
    }else check(buffer.readUInt32LE(j+14)===e.crc&&buffer.readUInt32LE(j+18)===e.compressed&&buffer.readUInt32LE(j+22)===e.inflated)
    ranges.push({start:j,end:last})
  }
  ranges.sort((a,b)=>a.start-b.start)
  let cursor=0
  for(const range of ranges){check(range.start===cursor);cursor=range.end}
  check(cursor===start)
  return metadata
}
async function readArchive(buffer:Buffer){
  check(buffer.length<=maxXlsxBytes)
  const {count,start,end}=locateCentral(buffer),metadata=validateCentral(buffer,start,end,count)
  const zip=await new Promise<ZipFile>((resolve,reject)=>fromBuffer(buffer,{lazyEntries:true,validateEntrySizes:true,strictFileNames:true,autoClose:false},(error,file)=>error||!file?reject(new WorkbookError()):resolve(file)))
  try{
    const parts=new Map<string,string>();let total=0
    await new Promise<void>((resolve,reject)=>{
      zip.on('error',()=>reject(new WorkbookError()))
      zip.on('end',()=>resolve())
      zip.on('entry',(entry:Entry)=>{
        const m=metadata.get(entry.fileName)
        if(!m||parts.has(entry.fileName)||entry.compressedSize!==m.compressed||entry.uncompressedSize!==m.inflated||entry.relativeOffsetOfLocalHeader!==m.offset||entry.crc32!==m.crc||entry.generalPurposeBitFlag!==m.flags||entry.compressionMethod!==m.method){reject(new WorkbookError());return}
        zip.openReadStream(entry,(error,stream)=>{
          if(error||!stream){reject(new WorkbookError());return}
          const chunks:Buffer[]=[];let size=0
          stream.on('error',()=>reject(new WorkbookError()))
          stream.on('data',(chunk:Buffer)=>{
            size+=chunk.length;total+=chunk.length
            if(size>maxEntry||size>m.inflated||total>maxInflated){stream.destroy(new WorkbookError());return}
            chunks.push(chunk)
          })
          stream.on('end',()=>{
            try{
              const bytes=Buffer.concat(chunks,size);check(size===m.inflated&&crc32(bytes)===m.crc)
              parts.set(entry.fileName,new TextDecoder('utf-8',{fatal:true}).decode(bytes));zip.readEntry()
            }catch{reject(new WorkbookError())}
          })
        })
      })
      zip.readEntry()
    })
    check(parts.size===count)
    return parts
  }finally{zip.close()}
}
type XmlNode={tag:SaxesTagNS;text:string;children:XmlNode[]}
const forbidden=new Set(['f','formula','formula1','formula2','definedName','externalLink','externalReferences','hyperlink','hyperlinks','oleObject','oleObjects','control','controls','drawing','legacyDrawing','legacyDrawingHF','extLst','alternateContent','AlternateContent','conditionalFormatting'])
function xmlTree(xml:string){
  // Only UTF-8; forbid declarations that could introduce entities or external expansion.
  check(!/<!\s*(?:DOCTYPE|ENTITY)/i.test(xml))
  const parser=new SaxesParser({xmlns:true}),stack:XmlNode[]=[];let root:XmlNode|undefined,count=0
  parser.on('error',()=>{throw new WorkbookError()})
  parser.on('doctype',()=>{throw new WorkbookError()})
  parser.on('processinginstruction',()=>{throw new WorkbookError()})
  parser.on('opentag',tag=>{
    check(++count<=100000&&stack.length<32&&Object.keys(tag.attributes).length<=40&&!forbidden.has(tag.local))
    const node:XmlNode={tag,text:'',children:[]}
    if(stack.length)stack[stack.length-1].children.push(node);else{check(!root);root=node}
    stack.push(node)
  })
  const text=(value:string)=>{if(stack.length){const node=stack[stack.length-1];check(node.text.length+value.length<=65536);node.text+=value}else check(!value.trim())}
  parser.on('text',text);parser.on('cdata',()=>{throw new WorkbookError()});parser.on('closetag',()=>{stack.pop()})
  parser.write(xml).close()
  check(root&&stack.length===0)
  return root
}
const attr=(node:XmlNode,name:string)=>node.tag.attributes[name]?.value
const children=(node:XmlNode,local:string,uri=spreadsheet)=>node.children.filter(c=>c.tag.local===local&&c.tag.uri===uri)
function one(node:XmlNode,local:string,uri=spreadsheet){const found=children(node,local,uri);check(found.length===1);return found[0]}
function relationships(node:XmlNode,paths:Record<string,string>,absolutePrefix:string){
  check(node.tag.uri===packageRel&&node.tag.local==='Relationships'&&node.text.trim()==='')
  const ids=new Map<string,string>()
  for(const child of node.children){
    check(child.tag.uri===packageRel&&child.tag.local==='Relationship')
    const mode=attr(child,'TargetMode'),rawTarget=attr(child,'Target'),type=attr(child,'Type'),id=attr(child,'Id')
    // OPC package-absolute forms emitted by spreadsheet editors are accepted
    // only when their exact suffix is already allowlisted. No general URL/path resolution.
    const target=rawTarget?.startsWith(absolutePrefix)?rawTarget.slice(absolutePrefix.length):rawTarget
    check((mode===undefined||mode==='Internal')&&target&&type&&id&&!ids.has(id)&&!Array.from(ids.values()).includes(target)&&paths[target]===type&&child.children.length===0)
    ids.set(id,target)
  }
  return ids
}
const rootTargets={
  'xl/workbook.xml':rel+'/officeDocument',
  'docProps/core.xml':'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties',
  'docProps/app.xml':rel+'/extended-properties'
}
const workbookTargets={
  'worksheets/sheet1.xml':rel+'/worksheet','worksheets/sheet2.xml':rel+'/worksheet',
  'sharedStrings.xml':rel+'/sharedStrings','styles.xml':rel+'/styles','theme/theme1.xml':rel+'/theme'
}
function parseSheet(root:XmlNode,strings:string[],maxRows:number,maxCols:number){
  check(root.tag.local==='worksheet'&&root.tag.uri===spreadsheet)
  const rows=one(root,'sheetData'),out=new Map<number,(string|null)[]>()
  for(const col of children(root,'cols').flatMap(node=>children(node,'col')))check(!['1','true'].includes(attr(col,'hidden')??''))
  for(const row of rows.children){
    check(row.tag.uri===spreadsheet&&row.tag.local==='row'&&!['1','true'].includes(attr(row,'hidden')??''))
    const ref=attr(row,'r');check(ref&&/^[1-9]\d*$/.test(ref));const number=Number(ref)
    check(number<=maxRows&&!out.has(number))
    const cells:Array<string|null>=Array.from({length:maxCols},()=>null),used=new Set<number>()
    for(const cell of row.children){
      check(cell.tag.uri===spreadsheet&&cell.tag.local==='c'&&!cell.text.trim()&&Object.values(cell.tag.attributes).every(a=>!a.uri&&['r','t','s'].includes(a.local)))
      const style=attr(cell,'s');check(style===undefined||/^\d{1,6}$/.test(style))
      const address=attr(cell,'r'),match=address&&/^([A-Z]{1,2})([1-9]\d*)$/.exec(address)
      check(match&&Number(match[2])===number)
      let col=0;for(const letter of match[1])col=col*26+letter.charCodeAt(0)-64
      check(col>=1&&col<=maxCols&&!used.has(col));used.add(col)
      const type=attr(cell,'t')??'n'
      let value:string|null=null
      if(type==='inlineStr'){
        check(!cell.text.trim())
        if(cell.children.length===0)value=null
        else{const rich=one(cell,'is');check(rich.children.length===1&&!rich.text.trim());const t=one(rich,'t');check(t.children.length===0);value=t.text}
      }
      else if(type==='s'){const vnode=one(cell,'v');check(vnode.children.length===0);const v=vnode.text;check(/^\d{1,6}$/.test(v)&&Number(v)<strings.length);value=strings[Number(v)]}
      else if(type==='n'){
        const v=children(cell,'v');check(v.length<=1&&v.every(n=>n.children.length===0));value=v[0]?.text??null
        if(value!==null&&value!=='')check((maxCols!==17||col>7)&&/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[Ee][+-]?\d+)?$/.test(value))
      }else throw new WorkbookError()
      check(cell.children.length<=1&&cell.children.every(n=>n.tag.uri===spreadsheet&&['v','is'].includes(n.tag.local)))
      if(value!==null)check(value.length<=1024&&!/\p{Cc}/u.test(value))
      cells[col-1]=value
    }
    out.set(number,cells)
  }
  return out
}
export async function parseWorkbook(buffer:Buffer):Promise<ImportRow[]>{
  try{
    const parts=await readArchive(buffer),trees=new Map([...parts].map(([name,xml])=>[name,xmlTree(xml)]))
    const tree=(name:string)=>{const value=trees.get(name);check(value);return value}
    const types=tree('[Content_Types].xml')
    check(types.tag.uri===contentTypes&&types.tag.local==='Types')
    for(const n of types.children){
      check(n.tag.uri===contentTypes&&(n.tag.local==='Default'||n.tag.local==='Override'))
      const type=attr(n,'ContentType')??''
      check(!/macro|binary|externalLink|vba|oleObject/i.test(type))
      if(n.tag.local==='Override')check(allowed.has((attr(n,'PartName')??'').slice(1)))
      else check(['xml','rels'].includes(attr(n,'Extension')??''))
    }
    const root=relationships(tree('_rels/.rels'),rootTargets,'/')
    check([...root.values()].includes('xl/workbook.xml')&&[...root.values()].every(name=>parts.has(name)))
    const links=relationships(tree('xl/_rels/workbook.xml.rels'),workbookTargets,'/xl/')
    check([...links.values()].every(name=>parts.has('xl/'+name)))
    const book=tree('xl/workbook.xml');check(book.tag.uri===spreadsheet&&book.tag.local==='workbook')
    const names=children(book,'definedNames');check(names.length<=1&&names.every(n=>n.children.length===0&&!n.text.trim()&&Object.keys(n.tag.attributes).length===0))
    const sheets=one(book,'sheets');check(sheets.children.length===2)
    for(const [index,name] of ['Results','Reference'].entries()){
      const sheet=sheets.children[index];check(sheet.tag.uri===spreadsheet&&sheet.tag.local==='sheet'&&attr(sheet,'name')===name&&(attr(sheet,'state')??'visible')==='visible')
      const id=Object.values(sheet.tag.attributes).find(a=>a.local==='id'&&a.uri===rel)?.value
      check(id&&links.get(id)==='worksheets/sheet'+(index+1)+'.xml')
    }
    const strings:string[]=[]
    if(parts.has('xl/sharedStrings.xml')){
      const shared=tree('xl/sharedStrings.xml');check(shared.tag.uri===spreadsheet&&shared.tag.local==='sst'&&shared.children.length<=100000)
      for(const item of shared.children){check(item.tag.local==='si'&&item.tag.uri===spreadsheet&&item.children.length===1);const t=one(item,'t');check(t.children.length===0);strings.push(t.text)}
    }
    const results=parseSheet(tree('xl/worksheets/sheet1.xml'),strings,51,17)
    parseSheet(tree('xl/worksheets/sheet2.xml'),strings,2505,9)
    check(results.has(1)&&results.get(1)!.every((value,index)=>value===importHeaders[index]))
    const rows:ImportRow[]=[]
    for(const [number,cells] of [...results].sort((a,b)=>a[0]-b[0])){
      if(number===1||cells.every(cell=>cell===null||cell===''))continue
      const [source,versionId,protocolVersionId,stageId,date,timeZone,visibility,...scores]=cells
      rows.push({rowNumber:number,source:source??'',versionId:versionId??'',protocolVersionId:protocolVersionId??'',stageId:stageId??'',date:date??'',timeZone:timeZone??'',visibility:visibility??'',scores:scores.map(value=>value===''?null:value)})
    }
    const validated=importPreview.safeParse({rows});check(validated.success)
    return validated.data.rows
  }catch{throw new WorkbookError()}
}
const escape=(value:string)=>value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&apos;')
const column=(index:number)=>String.fromCharCode(65+index)
function sheet(rows:string[][]){
  return '<worksheet xmlns="'+spreadsheet+'"><sheetData>'+rows.map((row,index)=>'<row r="'+(index+1)+'">'+row.map((value,col)=>'<c r="'+column(col)+(index+1)+'" t="inlineStr"><is><t xml:space="preserve">'+escape(value)+'</t></is></c>').join('')+'</row>').join('')+'</sheetData></worksheet>'
}
export async function createWorkbook(reference:string[][]){
  check(reference.length<=2505&&reference.every(row=>row.length<=9))
  // Keep generated templates below the same upload and inflation budgets, even
  // when every user-authored label is maximally long or XML-escaped.
  // Reference labels are display-only; remove control/noncharacter code points
  // without altering identifiers or immutable stored version metadata.
  reference=reference.map(row=>row.map(value=>value.replace(/[\p{Cc}\uD800-\uDFFF\uFFFE\uFFFF]/gu,' ')))
  let safeReference=reference
  const budget=700*1024
  if(Buffer.byteLength(sheet(reference))>budget){
    const notes=reference.filter(row=>row.length===1).slice(-4)
    const note=['Reference truncated by file-size limit; use exact IDs from the app for further entries.']
    const data=reference.filter(row=>row.length>1)
    // Round-robin by source avoids completely dropping a later category.
    const header=data.shift()??[]
    const groups=['BUILT_IN','EXTERNAL','PROTOCOL'].map(kind=>{
      const versions=new Map<string,string[][]>()
      for(const row of data.filter(row=>row[0]===kind)){const group=versions.get(row[1])??[];group.push(row);versions.set(row[1],group)}
      return [...versions.values()]
    })
    const selected:string[][]=[header];let used=Buffer.byteLength(sheet([header,...notes,note]))
    outer:for(let index=0;index<Math.max(...groups.map(group=>group.length));index++)for(const group of groups){
      const rows=group[index];if(!rows)continue
      const size=Buffer.byteLength(sheet(rows))+100*rows.length
      if(used+size>budget)break outer
      selected.push(...rows);used+=size
    }
    const included=new Set(selected.slice(1).map(row=>row[0]+':'+row[1])).size
    safeReference=[...selected,...notes,note,['Included complete versions after truncation: '+included]]
  }
  const zip=new Writer(),parts:Record<string,string>={
    '[Content_Types].xml':'<Types xmlns="'+contentTypes+'"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    '_rels/.rels':'<Relationships xmlns="'+packageRel+'"><Relationship Id="rId1" Type="'+rel+'/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml':'<workbook xmlns="'+spreadsheet+'" xmlns:r="'+rel+'"><sheets><sheet name="Results" sheetId="1" r:id="rId1"/><sheet name="Reference" sheetId="2" r:id="rId2"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':'<Relationships xmlns="'+packageRel+'"><Relationship Id="rId1" Type="'+rel+'/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="'+rel+'/worksheet" Target="worksheets/sheet2.xml"/></Relationships>',
    'xl/worksheets/sheet1.xml':sheet([importHeaders]),
    'xl/worksheets/sheet2.xml':sheet(safeReference)
  }
  for(const [name,value] of Object.entries(parts))zip.addBuffer(Buffer.from(value),name,{compress:true})
  const chunks:Buffer[]=[];let length=0
  return new Promise<Buffer>((resolve,reject)=>{
    zip.outputStream.on('error',reject)
    zip.outputStream.on('data',(data:Buffer)=>{length+=data.length;if(length>maxXlsxBytes){reject(new WorkbookError());return}chunks.push(data)})
    zip.outputStream.on('end',()=>resolve(Buffer.concat(chunks,length)));zip.end()
  })
}
