import type {PoolClient} from 'pg'
import type {CatalogQuery} from './catalog.schemas.js'
import {blockedUrlProjection} from './url-block.js'
import {catalogPage} from './catalog-pagination.js'
export function savedTestQueries(db:PoolClient){
  return {
    async saveFavorite(owner:string,kind:'BUILT_IN'|'EXTERNAL',id:string,rowId:string){
      if((await db.query('SELECT 1 FROM psychologist_saved_tests WHERE owner_psychologist_id=$1 AND kind=$2 AND COALESCE(template_id,external_test_id)=$3',[owner,kind,id])).rowCount)return true
      const locked=await db.query(kind==='BUILT_IN'?'SELECT id FROM test_templates WHERE id=$1 FOR SHARE':'SELECT id FROM external_catalog_tests WHERE id=$1 FOR SHARE',[id]);if(!locked.rowCount)return false
      const allowed=await db.query(kind==='BUILT_IN'?"SELECT 1 FROM test_templates t WHERE t.id=$1 AND t.scope='GLOBAL' AND EXISTS(SELECT 1 FROM test_template_versions v WHERE v.template_id=t.id)":"SELECT 1 FROM external_catalog_tests WHERE id=$1 AND status='ACTIVE'",[id]);if(!allowed.rowCount)return false
      await db.query('INSERT INTO psychologist_saved_tests(id,owner_psychologist_id,kind,template_id,external_test_id) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',[rowId,owner,kind,kind==='BUILT_IN'?id:null,kind==='EXTERNAL'?id:null]);return true
    },
    async removeFavorite(owner:string,kind:'BUILT_IN'|'EXTERNAL',id:string){await db.query('DELETE FROM psychologist_saved_tests WHERE owner_psychologist_id=$1 AND kind=$2 AND COALESCE(template_id,external_test_id)=$3',[owner,kind,id])},
    listFavorites(owner:string,q:CatalogQuery){return catalogPage<{kind:'BUILT_IN'|'EXTERNAL';id:string;savedAt:Date;item:unknown}>(db,`SELECT f.kind,COALESCE(f.template_id,f.external_test_id) id,f.saved_at AS "savedAt",
      CASE WHEN f.kind='BUILT_IN' AND bv.id IS NOT NULL AND t.scope='GLOBAL' THEN jsonb_build_object('templateId',t.id,'scope',t.scope,'sourceVersionId',t.source_version_id,'copyAllowed',t.copy_allowed,'kind',bv.kind,'title',bv.title,'author',bv.author,'versionId',bv.id,'versionNumber',bv.version_number,'publishedAt',bv.published_at,'questionCount',jsonb_array_length(bv.questions))
      WHEN f.kind='EXTERNAL' AND e.status='ACTIVE' THEN jsonb_build_object('id',e.id,'versionId',v.id,'versionNumber',v.version_number,'title',v.title,'url',v.url,'sourceNote',v.source_note,'publishedAt',v.published_at,'coverKey',v.cover_key,'blocked',${blockedUrlProjection('v.url')}) ELSE NULL END item
      FROM psychologist_saved_tests f LEFT JOIN test_templates t ON t.id=f.template_id LEFT JOIN LATERAL (SELECT * FROM test_template_versions WHERE template_id=t.id ORDER BY version_number DESC LIMIT 1) bv ON true
      LEFT JOIN external_catalog_tests e ON e.id=f.external_test_id LEFT JOIN external_catalog_test_versions v ON v.id=e.current_version_id
      WHERE f.owner_psychologist_id=$1`,[owner],q,'"savedAt" DESC,id')}
  }
}
