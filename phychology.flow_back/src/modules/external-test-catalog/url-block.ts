import type {PoolClient} from 'pg'
export async function lockExternalUrl(db:PoolClient,url:string){await db.query('SELECT lock_external_catalog_url($1)',[url])}
export async function externalUrlBlocked(db:PoolClient,url:string){return Boolean((await db.query('SELECT 1 FROM external_catalog_blocked_urls WHERE url=$1 AND released_at IS NULL',[url])).rowCount)}
export const blockedUrlProjection=(column:string)=>`EXISTS(SELECT 1 FROM external_catalog_blocked_urls b WHERE b.url=${column} AND b.released_at IS NULL)`
