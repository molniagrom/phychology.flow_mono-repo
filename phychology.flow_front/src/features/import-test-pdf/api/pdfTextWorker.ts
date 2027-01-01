import {getDocument,PDFWorker,type PDFDocumentProxy,type PDFDocumentLoadingTask} from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.mjs?url'
import type {PdfSourcePage} from '../model/pdfDraftParser'

export const PDF_IMPORT_LIMITS={fileBytes:10*1024*1024,documentPages:100,selectedPages:20,textChars:100_000,textItems:10_000,timeoutMs:15_000} as const
export type PdfImportErrorCode='INVALID_FILE'|'FILE_LIMIT'|'PAGE_LIMIT'|'INVALID_RANGE'|'TEXT_LIMIT'|'TIMEOUT'|'CANCELLED'|'PROTECTED'|'UNREADABLE'
export class PdfImportError extends Error{
 readonly code:PdfImportErrorCode
 constructor(code:PdfImportErrorCode){super(code);this.code=code;this.name='PdfImportError'}
}
export type ExtractedPdfPage=PdfSourcePage&{layoutWarning:boolean;controlWarning:boolean}
export type PdfExtraction={pageCount:number;pages:ExtractedPdfPage[]}
const control=(c:string)=>{const n=c.codePointAt(0)!;return /\p{Cf}/u.test(c)||n<=8||n>=11&&n<=31||n>=127&&n<=159}
// The PDF.js worker must never fetch CMaps, fonts, WASM or arbitrary resource URLs.
class DenyBinaryDataFactory{
 fetch():Promise<never>{return Promise.reject(new PdfImportError('UNREADABLE'))}
}
function active(signal:AbortSignal){if(signal.aborted)throw new PdfImportError('CANCELLED')}
function checkFile(file:File){
 if(!Number.isSafeInteger(file.size)||file.size<5)throw new PdfImportError('INVALID_FILE')
 if(file.size>PDF_IMPORT_LIMITS.fileBytes)throw new PdfImportError('FILE_LIMIT')
}
function assertMagic(bytes:Uint8Array){
 if(bytes.length<5||bytes[0]!==0x25||bytes[1]!==0x50||bytes[2]!==0x44||bytes[3]!==0x46||bytes[4]!==0x2d)throw new PdfImportError('INVALID_FILE')
}
type PageProgress=(complete:number,total:number)=>void

/**
 * One explicit native PDF.js worker per operation. No GlobalWorkerOptions fallback,
 * URL loading, remote fonts/CMaps/WASM, render/annotations/actions/attachments.
 * The outer race bounds browser wait and terminates the worker even on a stuck parser.
 */
async function withDocument<T>(file:File,external:AbortSignal,work:(document:PDFDocumentProxy,signal:AbortSignal)=>Promise<T>):Promise<T>{
 checkFile(file)
 if(external.aborted)throw new PdfImportError('CANCELLED')
 const timeout=AbortSignal.timeout(PDF_IMPORT_LIMITS.timeoutMs)
 const signal=AbortSignal.any([external,timeout])
 let port:Worker|null=null,worker:PDFWorker|null=null,task:PDFDocumentLoadingTask|null=null
 let rejectStop:(error:PdfImportError)=>void=()=>{}
 const stopped=new Promise<never>((_,reject)=>{rejectStop=reject})
 const cancel=()=>{
  port?.terminate()
  rejectStop(new PdfImportError(timeout.aborted?'TIMEOUT':'CANCELLED'))
 }
 signal.addEventListener('abort',cancel,{once:true})
 const run=async()=>{
  const bytes=new Uint8Array(await file.arrayBuffer())
  active(signal);assertMagic(bytes)
  const url=new URL(workerUrl,window.location.origin)
  if(url.origin!==window.location.origin||!['http:','https:'].includes(url.protocol))throw new PdfImportError('UNREADABLE')
  port=new Worker(url,{type:'module',name:'local-pdf-text-import'})
  worker=PDFWorker.create({port})
  task=getDocument({data:bytes,worker,stopAtErrors:true,useWorkerFetch:false,useWasm:false,
   disableFontFace:true,useSystemFonts:false,enableXfa:false,disableWorkerRendering:true,
   isOffscreenCanvasSupported:false,isImageDecoderSupported:false,disableRange:true,disableStream:true,disableAutoFetch:true,
   BinaryDataFactory:DenyBinaryDataFactory,verbosity:0})
  task.onPassword=()=>{port?.terminate();rejectStop(new PdfImportError('PROTECTED'))}
  const document=await task.promise
  active(signal)
  if(!Number.isSafeInteger(document.numPages)||document.numPages<1)throw new PdfImportError('UNREADABLE')
  if(document.numPages>PDF_IMPORT_LIMITS.documentPages)throw new PdfImportError('PAGE_LIMIT')
  return work(document,signal)
 }
 try{return await Promise.race([run(),stopped])}
 catch(error){
  if(timeout.aborted)throw new PdfImportError('TIMEOUT')
  if(external.aborted)throw new PdfImportError('CANCELLED')
  if(error instanceof PdfImportError)throw error
  // Never expose parser exception text or document metadata.
  throw new PdfImportError('UNREADABLE')
 }finally{
  signal.removeEventListener('abort',cancel)
  // Destroy transport best-effort and synchronously terminate the dedicated native worker.
  if(task)void (task as PDFDocumentLoadingTask).destroy().catch(()=>{})
  if(worker)(worker as PDFWorker).destroy()
  if(port)(port as Worker).terminate()
 }
}
export function inspectPdf(file:File,signal:AbortSignal):Promise<number>{
 return withDocument(file,signal,async document=>document.numPages)
}
function visibleText(raw:string){
 let changed=false
 const text=[...raw].map(c=>{if(!control(c))return c;changed=true;return '⟦U+'+c.codePointAt(0)!.toString(16).toUpperCase().padStart(4,'0')+'⟧'}).join('')
 return {text,changed}
}
type TextItem={str:string;transform:number[];width:number;height:number;hasEOL:boolean;dir:string}
const isTextItem=(value:unknown):value is TextItem=>typeof value==='object'&&value!==null&&'str' in value&&typeof value.str==='string'&&'transform' in value&&Array.isArray(value.transform)&&'width' in value&&typeof value.width==='number'&&'height' in value&&typeof value.height==='number'&&'hasEOL' in value&&typeof value.hasEOL==='boolean'&&'dir' in value&&typeof value.dir==='string'

/** Extract the selected pages sequentially; cap decoded item/text totals while streaming. */
export function extractPdf(file:File,start:number,end:number,signal:AbortSignal,onProgress:PageProgress):Promise<PdfExtraction>{
 if(!Number.isInteger(start)||!Number.isInteger(end)||start<1||end<start||end-start+1>PDF_IMPORT_LIMITS.selectedPages)return Promise.reject(new PdfImportError('INVALID_RANGE'))
 return withDocument(file,signal,async(document,operationSignal)=>{
  if(end>document.numPages)throw new PdfImportError('INVALID_RANGE')
  const pages:ExtractedPdfPage[]=[]
  let totalChars=0,totalItems=0
  for(let n=start;n<=end;n++){
   active(operationSignal)
   const page=await document.getPage(n)
   const reader=page.streamTextContent({includeMarkedContent:false,disableNormalization:true}).getReader()
   const parts:string[]=[]
   let previous:TextItem|null=null,layoutWarning=false,controlWarning=false,lineOpen=false,ended=false
   const append=(text:string)=>{
    totalChars+=text.length
    if(totalChars>PDF_IMPORT_LIMITS.textChars)throw new PdfImportError('TEXT_LIMIT')
    if(text)parts.push(text)
   }
   const newline=()=>{if(lineOpen){append('\n');lineOpen=false}}
   try{
    while(true){
     active(operationSignal)
     const chunk=await reader.read()
     if(chunk.done){ended=true;break}
     if(!chunk.value||!Array.isArray(chunk.value.items))throw new PdfImportError('UNREADABLE')
     for(const item of chunk.value.items){
      if(++totalItems>PDF_IMPORT_LIMITS.textItems)throw new PdfImportError('TEXT_LIMIT')
      if(!isTextItem(item))continue
      if(item.str.length>PDF_IMPORT_LIMITS.textChars-totalChars)throw new PdfImportError('TEXT_LIMIT')
      if(item.dir!=='ltr'||item.transform.length<6||!item.transform.every(Number.isFinite))layoutWarning=true
      if(previous){
       const y=Math.abs(item.transform[5]-previous.transform[5])
       const tolerance=Math.max(2,Math.abs(previous.height)*.5)
       if(y>tolerance){newline()}
       else{
        const gap=item.transform[4]-(previous.transform[4]+previous.width)
        if(gap>Math.max(30,Math.abs(previous.height)*3)||gap<-Math.max(30,Math.abs(previous.height)*3))layoutWarning=true
        if(lineOpen&&gap>1&&!/^\s/u.test(item.str)&&!/\s$/u.test(previous.str))append(' ')
       }
      }
      const visible=visibleText(item.str)
      if(visible.changed)controlWarning=true
      append(visible.text);if(visible.text)lineOpen=true
      if(item.hasEOL)newline()
      previous=item
     }
    }
   }finally{
    if(!ended)void reader.cancel().catch(()=>{})
    reader.releaseLock()
    page.cleanup()
   }
   const text=parts.join('')
   pages.push({page:n,text,layoutWarning,controlWarning})
   onProgress(pages.length,end-start+1)
  }
  return {pageCount:document.numPages,pages}
 })
}
