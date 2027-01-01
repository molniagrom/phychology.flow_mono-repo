import type {PoolClient} from 'pg'
export async function catalogPage<T>(db:PoolClient,sql:string,params:unknown[],q:{page:number;limit:number},order:string){
  const n=params.length+1,m=n+1
  const r=(await db.query<{items:T[];total:number}>(`WITH visible AS MATERIALIZED (${sql}), selected AS (SELECT * FROM visible ORDER BY ${order} LIMIT $${n} OFFSET $${m})
    SELECT (SELECT count(*)::int FROM visible) total,COALESCE((SELECT jsonb_agg(to_jsonb(selected) ORDER BY ${order}) FROM selected),'[]'::jsonb) items`,[...params,q.limit,(q.page-1)*q.limit])).rows[0]!
  return {...r,page:q.page,limit:q.limit}
}
