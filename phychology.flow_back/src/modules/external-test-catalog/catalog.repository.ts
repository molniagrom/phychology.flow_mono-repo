import type {PoolClient} from 'pg'
import type {CatalogQuery,DraftInput,PatchInput} from './catalog.schemas.js'
import {catalogPage} from './catalog-pagination.js'
import {blockedUrlProjection} from './url-block.js'
export type VersionRow={id:string;versionId:string;versionNumber:number;title:string;url:string;sourceNote:string;publishedAt:Date;coverKey:'DEFAULT';blocked:boolean}
export type CardRow={id:string;status:'DRAFT'|'ACTIVE'|'ARCHIVED';revision:number;currentVersionId:string|null;hasDraft:boolean;draftTitle:string|null;version:VersionRow|null}
export type DraftRow={id:string;revision:number;baseVersionId:string|null;title:string;url:string;sourceNote:string;coverKey:'DEFAULT'}
export type BlockRow={id:string;url:string;reason:string;revision:number;blockedAt:Date;releasedAt:Date|null}
const version=`v.test_id id,v.id AS "versionId",v.version_number AS "versionNumber",v.title,v.url,v.source_note AS "sourceNote",v.published_at AS "publishedAt",v.cover_key AS "coverKey",${blockedUrlProjection('v.url')} blocked`
const card=`t.id,t.status,t.revision,t.current_version_id AS "currentVersionId",EXISTS(SELECT 1 FROM external_catalog_test_drafts d WHERE d.test_id=t.id) AS "hasDraft",(SELECT d.title FROM external_catalog_test_drafts d WHERE d.test_id=t.id) AS "draftTitle",
 CASE WHEN v.id IS NULL THEN NULL ELSE jsonb_build_object('id',v.test_id,'versionId',v.id,'versionNumber',v.version_number,'title',v.title,'url',v.url,'sourceNote',v.source_note,'publishedAt',v.published_at,'coverKey',v.cover_key,'blocked',${blockedUrlProjection('v.url')}) END version`
const draft=`test_id id,revision,base_version_id AS "baseVersionId",title,url,source_note AS "sourceNote",cover_key AS "coverKey"`
const block=`id,url,reason,revision,blocked_at AS "blockedAt",released_at AS "releasedAt"`
export function catalogQueries(db:PoolClient){
  return {
    async authorizeAdmin(owner:string,hash:string){
      if(!(await db.query('SELECT id FROM admin_accounts WHERE id=$1 FOR SHARE',[owner])).rowCount)return false
      if(!(await db.query('SELECT id FROM admin_sessions WHERE admin_id=$1 AND token_hash=$2 FOR SHARE',[owner,hash])).rowCount)return false
      return Boolean((await db.query(`SELECT 1 FROM admin_sessions WHERE admin_id=$1 AND token_hash=$2
        AND revoked_at IS NULL AND expires_at>clock_timestamp() AND last_activity_at>clock_timestamp()-interval '15 minutes'`,[owner,hash])).rowCount)
    },
    async lockReceipt(owner:string,id:string){await db.query("SELECT pg_advisory_xact_lock(hashtextextended('catalog-receipt:'||$1::text||':'||$2::text,0))",[owner,id])},
    async receipt(owner:string,id:string){return (await db.query<{digest:string;response:unknown}>('SELECT digest,response FROM external_catalog_mutation_receipts WHERE admin_id=$1 AND request_id=$2',[owner,id])).rows[0]},
    async saveReceipt(owner:string,id:string,digest:string,response:unknown){await db.query('INSERT INTO external_catalog_mutation_receipts(admin_id,request_id,digest,response) VALUES($1,$2,$3,$4::jsonb)',[owner,id,digest,JSON.stringify(response)])},
    async card(id:string,lock=false){if(lock&&!(await db.query('SELECT id FROM external_catalog_tests WHERE id=$1 FOR UPDATE',[id])).rowCount)return undefined
      return (await db.query<CardRow>(`SELECT ${card} FROM external_catalog_tests t LEFT JOIN external_catalog_test_versions v ON v.id=t.current_version_id WHERE t.id=$1`,[id])).rows[0]},
    async draft(id:string){return (await db.query<DraftRow>(`SELECT ${draft} FROM external_catalog_test_drafts WHERE test_id=$1`,[id])).rows[0]},
    async createCard(id:string,owner:string){await db.query('INSERT INTO external_catalog_tests(id,created_by_admin_id) VALUES($1,$2)',[id,owner])},
    async createDraft(id:string,base:string|null,input:Pick<DraftInput,'title'|'url'|'sourceNote'>){return (await db.query<DraftRow>(`INSERT INTO external_catalog_test_drafts(test_id,base_version_id,title,url,source_note) VALUES($1,$2,$3,$4,$5) RETURNING ${draft}`,[id,base,input.title,input.url,input.sourceNote])).rows[0]},
    async patchDraft(id:string,input:PatchInput){return (await db.query<DraftRow>(`UPDATE external_catalog_test_drafts SET title=$3,url=$4,source_note=$5,revision=revision+1,updated_at=clock_timestamp() WHERE test_id=$1 AND revision=$2 RETURNING ${draft}`,[id,input.expectedRevision,input.title,input.url,input.sourceNote])).rows[0]},
    async duplicate(id:string,url:string){return Boolean((await db.query('SELECT 1 FROM external_catalog_tests WHERE active_url=$2 AND id<>$1',[id,url])).rowCount)},
    async publish(id:string,versionId:string,owner:string,n:number,d:DraftRow){await db.query('INSERT INTO external_catalog_test_versions(id,test_id,version_number,title,url,source_note,published_by_admin_id) VALUES($1,$2,$3,$4,$5,$6,$7)',[versionId,id,n,d.title,d.url,d.sourceNote,owner]);await db.query("UPDATE external_catalog_tests SET status='ACTIVE',current_version_id=$2,active_url=$3,revision=revision+1 WHERE id=$1",[id,versionId,d.url]);await db.query('DELETE FROM external_catalog_test_drafts WHERE test_id=$1',[id])},
    async archive(id:string){await db.query("UPDATE external_catalog_tests SET status='ARCHIVED',active_url=NULL,revision=revision+1 WHERE id=$1",[id])},
    async activeVersion(versionId:string,lock=false){if(lock&&!(await db.query(`SELECT t.id FROM external_catalog_tests t JOIN external_catalog_test_versions v ON v.test_id=t.id WHERE v.id=$1 AND t.status='ACTIVE' AND t.current_version_id=v.id FOR UPDATE OF t`,[versionId])).rowCount)return undefined
      return (await db.query<VersionRow>(`SELECT ${version} FROM external_catalog_tests t JOIN external_catalog_test_versions v ON v.id=t.current_version_id WHERE v.id=$1 AND t.status='ACTIVE'`,[versionId])).rows[0]},
    listAdmin(q:CatalogQuery){return catalogPage<CardRow>(db,`SELECT ${card} FROM external_catalog_tests t LEFT JOIN external_catalog_test_versions v ON v.id=t.current_version_id LEFT JOIN external_catalog_test_drafts d ON d.test_id=t.id
      WHERE ($1='ALL' OR t.status=$1) AND ($2='' OR strpos(lower(COALESCE(d.title,v.title,'')||' '||COALESCE(d.url,v.url,'')),lower($2))>0)`,[q.status,q.search],q,'id')},
    listPsych(q:CatalogQuery){return catalogPage<VersionRow>(db,`SELECT ${version} FROM external_catalog_tests t JOIN external_catalog_test_versions v ON v.id=t.current_version_id WHERE t.status='ACTIVE' AND ($1='' OR strpos(lower(v.title),lower($1))>0 OR (NOT ${blockedUrlProjection('v.url')} AND strpos(lower(v.url),lower($1))>0))`,[q.search],q,'title,id')},
    listBlocks(q:CatalogQuery){return catalogPage<BlockRow>(db,`SELECT ${block} FROM external_catalog_blocked_urls WHERE ($1='' OR strpos(lower(url),lower($1))>0)`,[q.search],q,'"blockedAt" DESC,id')},
    async block(id:string,owner:string,url:string,reason:string){return (await db.query<BlockRow>(`INSERT INTO external_catalog_blocked_urls(id,url,reason,blocked_by_admin_id) VALUES($1,$2,$3,$4) RETURNING ${block}`,[id,url,reason,owner])).rows[0]!},
    async getBlock(id:string){return (await db.query<BlockRow>(`SELECT ${block} FROM external_catalog_blocked_urls WHERE id=$1`,[id])).rows[0]},
    async release(id:string,owner:string,revision:number){return (await db.query<BlockRow>(`UPDATE external_catalog_blocked_urls SET released_at=clock_timestamp(),released_by_admin_id=$2,revision=revision+1 WHERE id=$1 AND revision=$3 AND released_at IS NULL RETURNING ${block}`,[id,owner,revision])).rows[0]},

  }
}
