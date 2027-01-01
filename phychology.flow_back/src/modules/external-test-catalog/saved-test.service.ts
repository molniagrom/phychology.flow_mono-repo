import {randomUUID} from 'node:crypto'
import type {PoolClient} from 'pg'
import {authorizePsychSession} from '../auth/psych-lock.service.js'
import {AuthError} from '../auth/auth.errors.js'
import type {VersionRow} from './catalog.repository.js'
import type {PublishedSummary} from '../test-templates/test-template.repository.js'
import {savedTestQueries} from './saved-test.repository.js'
import {versionDto} from './catalog.dto.js'
import type {CatalogQuery} from './catalog.schemas.js'
const missing=()=>new AuthError(404,'NOT_FOUND','Catalog item unavailable')
export function savedTestService(db:PoolClient){
  const repo=savedTestQueries(db)
  return {
    async listFavorites(token:unknown,owner:string,q:CatalogQuery){await authorizePsychSession(db,token,owner);const result=await repo.listFavorites(owner,q);return {...result,items:result.items.map(f=>{
      if(!f.item)return {...f,item:null,savedAt:new Date(f.savedAt).toISOString(),availability:'UNAVAILABLE'}
      if(f.kind==='EXTERNAL'){const item=versionDto(f.item as VersionRow,false);return {...f,item,savedAt:new Date(f.savedAt).toISOString(),availability:item.availability}}
      const item=f.item as PublishedSummary
      return {...f,item:{...item,publishedAt:new Date(item.publishedAt).toISOString()},savedAt:new Date(f.savedAt).toISOString(),availability:'AVAILABLE'}
    })}},
    async saveFavorite(token:unknown,owner:string,kind:'BUILT_IN'|'EXTERNAL',id:string){await authorizePsychSession(db,token,owner);if(!await repo.saveFavorite(owner,kind,id,randomUUID()))throw missing();return {saved:true}},
    async removeFavorite(token:unknown,owner:string,kind:'BUILT_IN'|'EXTERNAL',id:string){await authorizePsychSession(db,token,owner);await repo.removeFavorite(owner,kind,id);return {saved:false}},
  }
}
