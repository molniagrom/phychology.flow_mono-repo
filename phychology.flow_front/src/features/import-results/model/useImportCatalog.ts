import {useLayoutEffect,useState} from 'react'
import {z} from 'zod'
import {ApiError} from '@/shared/api/http'
import {getHistoricalVersions,getExternalHistoricalVersions,getHistoricalFields,type HistoricalVersion} from '@/entities/manual-results'
import {getExternalMethodVersion} from '@/entities/external-method'
import {getProtocolVersion,type PublishedProtocol} from '@/entities/protocol'
import type {ImportScope,ImportEditRow} from '@/entities/result-import'
import {verifyImportActor} from './useImportPreview'
import {catalogForSource,fieldsForSourceVersion} from './importDraft'
type Page={items:HistoricalVersion[];total:number}
type Fields={source:string;test:HistoricalVersion;fields:{id:string;label:string|null;min:string;max:string}[]}
const isUuid=(raw:string)=>z.uuid().safeParse(raw).success
const boundary=(e:unknown)=>e instanceof ApiError&&(e.status===401||e.status===403||e.code==='SESSION_CHANGED')
export function useImportCatalog(scope:ImportScope,row:ImportEditRow,accessBoundary:()=>void){
 const [versions,setVersions]=useState<(Page&{source:string})|null>(null),[protocols,setProtocols]=useState<Page|null>(null)
 const [fields,setFields]=useState<Fields|null>(null),[protocol,setProtocol]=useState<PublishedProtocol|null>(null)
 const [versionPage,setVersionPage]=useState(1),[protocolPage,setProtocolPage]=useState(1),[error,setError]=useState(false),[epoch,setEpoch]=useState(0)
 const {actorId,cardId}=scope,source=row.source,versionId=row.versionId,protocolVersionId=row.protocolVersionId
 useLayoutEffect(()=>{
  const c=new AbortController()
  if(source==='EXTERNAL'||source==='BUILT_IN')void (async()=>{try{
   const data=source==='EXTERNAL'?await getExternalHistoricalVersions({actorId,cardId},versionPage,c.signal):await getHistoricalVersions({actorId,cardId},'test',versionPage,c.signal)
   await verifyImportActor(actorId,c.signal)
   if(!c.signal.aborted)setVersions({source,items:data.items.map(i=>'methodId' in i?{templateId:i.methodId,versionId:i.versionId,versionNumber:i.versionNumber,title:i.title}:i),total:data.total})
  }catch(e){if(!c.signal.aborted){if(boundary(e))accessBoundary();else setError(true)}}})()
  return()=>c.abort()
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[actorId,cardId,source,versionPage,epoch])
 useLayoutEffect(()=>{
  const c=new AbortController()
  void (async()=>{try{const data=await getHistoricalVersions({actorId,cardId},'protocol',protocolPage,c.signal);await verifyImportActor(actorId,c.signal);if(!c.signal.aborted)setProtocols(data)}
   catch(e){if(!c.signal.aborted){if(boundary(e))accessBoundary();else setError(true)}}})()
  return()=>c.abort()
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[actorId,cardId,protocolPage,epoch])
 useLayoutEffect(()=>{
  const c=new AbortController()
  if(isUuid(versionId)&&(source==='BUILT_IN'||source==='EXTERNAL'))void (async()=>{try{
   const data=source==='EXTERNAL'?await getExternalMethodVersion(actorId,versionId,c.signal):await getHistoricalFields({actorId,cardId},versionId,c.signal)
   await verifyImportActor(actorId,c.signal)
   if(!c.signal.aborted)setFields('methodId' in data?{source,test:{templateId:data.methodId,versionId:data.versionId,versionNumber:data.versionNumber,title:data.title},fields:data.fields}:{source,test:data.test,fields:data.scales.map(s=>({id:s.scaleId,label:null,min:s.min,max:s.max}))})
  }catch(e){if(!c.signal.aborted){if(boundary(e))accessBoundary();else setError(true)}}})()
  return()=>c.abort()
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[actorId,cardId,source,versionId,epoch])
 useLayoutEffect(()=>{
  const c=new AbortController()
  if(isUuid(protocolVersionId))void (async()=>{try{const data=await getProtocolVersion(actorId,protocolVersionId,c.signal);await verifyImportActor(actorId,c.signal);if(!c.signal.aborted)setProtocol(data)}
   catch(e){if(!c.signal.aborted){if(boundary(e))accessBoundary();else setError(true)}}})()
  return()=>c.abort()
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[actorId,protocolVersionId,epoch])
 return {versions:catalogForSource(versions,source),protocols,fields:fieldsForSourceVersion(fields,source,versionId),protocol:protocol?.versionId===protocolVersionId?protocol:null,versionPage,protocolPage,setVersionPage:(page:number)=>{setVersions(null);setVersionPage(page)},setProtocolPage:(page:number)=>{setProtocols(null);setProtocolPage(page)},error,retry:()=>{setError(false);setVersions(null);setProtocols(null);setFields(null);setProtocol(null);setEpoch(n=>n+1)}}
}