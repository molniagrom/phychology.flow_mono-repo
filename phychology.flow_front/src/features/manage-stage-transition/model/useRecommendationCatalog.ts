import {useEffect,useState,useRef} from 'react'
import {flushSync} from 'react-dom'
import {getSession} from '@/entities/session'
import {getPublishedTemplates,TEMPLATE_LIMIT} from '@/entities/test-template'
import {getExternalMethods,EXTERNAL_METHOD_LIMIT} from '@/entities/external-method'
import {ApiError} from '@/shared/api/http'
import {catalogSource,type CatalogVM,type CatalogKind,type CatalogItem,type CatalogDetails} from './recommendationDraft'
import type {RecommendationSource} from '@/entities/stage-transition/model/recommendationSchemas'
export function useRecommendationCatalog(actorId:string,enabled:boolean,add:(source:RecommendationSource)=>boolean,onBoundary:()=>void):CatalogVM {
 const [kind,setKind]=useState<CatalogKind>('BUILT_IN'),[page,setPage]=useState(1),[epoch,setEpoch]=useState(0)
 const [data,setData]=useState<{kind:CatalogKind;page:number;epoch:number;items:CatalogItem[];total:number}|null>(null),[failed,setFailed]=useState<{kind:CatalogKind;page:number;epoch:number}|null>(null)
 const [previousEnabled,setPreviousEnabled]=useState(enabled)
 if(previousEnabled!==enabled){setPreviousEnabled(enabled);setEpoch(n=>n+1);setData(null);setFailed(null)}
 const boundary=useRef(onBoundary)
 useEffect(()=>{boundary.current=onBoundary},[onBoundary])
 useEffect(()=>{
  const retire=()=>flushSync(()=>{setEpoch(n=>n+1);setData(null);setFailed(null)})
  const hide=()=>{if(document.hidden)retire()}
  window.addEventListener('focus',retire);window.addEventListener('pagehide',retire);document.addEventListener('visibilitychange',hide)
  return()=>{window.removeEventListener('focus',retire);window.removeEventListener('pagehide',retire);document.removeEventListener('visibilitychange',hide)}
 },[])
 useEffect(()=>{
  if(!enabled||document.hidden)return
  const controller=new AbortController(),signal=AbortSignal.any([controller.signal,AbortSignal.timeout(15_000)])
  const verify=async()=>{if((await getSession(signal))?.id!==actorId)throw new ApiError(409,'SESSION_CHANGED')}
  void (async()=>{try{
   await verify()
   let items:CatalogItem[],total:number
   if(kind==='BUILT_IN'){
    const result=await getPublishedTemplates({role:'PSYCHOLOGIST',id:actorId},page,signal)
    items=result.items.map(t=>({kind,versionId:t.versionId,title:t.title,versionNumber:t.versionNumber,templateKind:t.kind}));total=result.total
   }else{
    const result=await getExternalMethods(actorId,page,signal)
    items=result.items.map(t=>({kind,versionId:t.versionId,title:t.title,versionNumber:t.versionNumber}));total=result.total
   }
   await verify()
   if(controller.signal.aborted||document.hidden)return
   setData({kind,page,epoch,items,total});setFailed(null)
  }catch(error){if(controller.signal.aborted)return;if(error instanceof ApiError&&(error.status===401||error.status===403||error.status===423||error.code==='SESSION_CHANGED')){boundary.current();return}setFailed({kind,page,epoch})}})()
  return()=>controller.abort()
 },[actorId,kind,page,epoch,enabled])
 const current=enabled&&data?.kind===kind&&data.page===page&&data.epoch===epoch?data:null
 const error=enabled&&failed?.kind===kind&&failed.page===page&&failed.epoch===epoch
 // Both current catalogue endpoints use 20-item pages; preserve exact page identity.
 const limit=kind==='BUILT_IN'?TEMPLATE_LIMIT:EXTERNAL_METHOD_LIMIT
 return {kind,page,total:current?.total??0,items:current?.items??[],status:error?'error':current?'ready':'loading',
  onKindChange:next=>{if(next!==kind){setKind(next);setPage(1);setEpoch(n=>n+1);setData(null);setFailed(null)}},onPageChange:next=>{if(next!==page&&next>=1&&next<=Math.max(1,Math.ceil((current?.total??0)/limit))){setPage(next);setEpoch(n=>n+1);setData(null);setFailed(null)}},onRetry:()=>setEpoch(n=>n+1),
  onAdd:(versionId:string,details?:CatalogDetails)=>{if(!current||document.hidden)return false;const item=current.items.find(x=>x.versionId===versionId);if(!item)return false;const source=catalogSource(item,details);return !!source&&add(source)}
 }
}
