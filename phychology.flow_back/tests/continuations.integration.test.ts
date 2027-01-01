import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {createServer} from 'node:http'
import {readdirSync} from 'node:fs'
import {test} from 'node:test'
import {Client} from 'pg'
import {pool} from '../src/db/pool.js'
import {auditPool,auditService} from '../src/modules/audit/audit.service.js'
import {createApp} from '../src/app.js'
import {stageTransitionService} from '../src/modules/client-cards/stage-transition.service.js'
import {assignmentService} from '../src/modules/test-assignments/assignment.service.js'
import {addCalendarDays} from '../src/modules/therapy-domain/series-schedule.js'
import {completedSeries} from './completed-series.fixture.js'

test('completed series: isolated transactions, history, access and competing confirmations',async()=>{
  assert.equal(process.env.NODE_ENV,'test');const u=new URL(process.env.DATABASE_URL??'')
  assert.equal(u.pathname,'/phychology_flow_test');assert.equal(u.username,'flow_test_app');assert.equal(u.port,'5432');assert.ok(['localhost','127.0.0.1','[::1]'].includes(u.hostname));assert.equal(u.search,'');assert.equal(u.hash,'')
  const admin=new Client({connectionString:u.href})
  await admin.connect()
  const schema='continuation_'+randomUUID().replaceAll('-','')
  const server=createServer(createApp())
  let created=false
  try{
  const t=(await admin.query('SELECT current_database() db,current_user role,host(inet_server_addr()) address,inet_server_port() port')).rows[0]
  assert.equal(t.db,'phychology_flow_test');assert.equal(t.role,'flow_test_app');assert.equal(t.port,5432);assert.ok(['127.0.0.1','::1'].includes(t.address))
    assert.match(schema,/^continuation_[a-f0-9]{32}$/)
    await admin.query('CREATE SCHEMA '+schema)
    created=true
    for(const p of [pool,auditPool]){
      p.options.options='-c search_path='+schema
      assert.equal((await p.query('SELECT current_schema() s')).rows[0].s,schema)
    }
    const db=await pool.connect()
    try{
      for(const file of readdirSync('migrations').filter(f=>f.endsWith('.mjs')).sort()){
        const migration=await import('../migrations/'+file) as {up(pgm:{sql(s:string):void}):void}
        const statements:string[]=[]
        migration.up({sql(s){statements.push(s)}})
        for(const sql of statements)await db.query(sql)
      }
      await db.query('BEGIN')
      const a=await completedSeries(db,'afterCompletion',10)
      const b=await completedSeries(db,'calendar',2)
      await db.query('COMMIT')
      await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)})
      const addr=server.address()
      assert.ok(addr&&typeof addr!=='string')
      const base='http://127.0.0.1:'+addr.port+'/api/v1'
      const root=(f:typeof a)=>'/psychologist/client-cards/'+f.card+'/assignments'
      const path=(f:typeof a)=>root(f)+'/'+f.assignment.id+'/continuations/'
      const headers=(f:typeof a)=>({Cookie:'pf_session='+f.ownerToken,'X-Expected-Psychologist-Id':f.owner.id})
      async function request(url:string,body:unknown,h:Record<string,string>=headers(a)){
        const r=await fetch(base+url,{method:body===undefined?'GET':'POST',headers:{Origin:process.env.APP_ORIGIN!,'Content-Type':'application/json',...h},body:JSON.stringify(body)})
        assert.equal(r.headers.get('cache-control'),'no-store')
        return {status:r.status,data:await r.json()}
      }
      const history=async()=> (await db.query(`SELECT to_jsonb(t) attempt,to_jsonb(o) occurrence,to_jsonb(r) result,to_jsonb(c) context
        FROM client_test_attempts t JOIN client_test_results r ON r.attempt_id=t.id
        JOIN client_test_occurrences o ON o.id=r.occurrence_id
        JOIN client_test_attempt_completion_context c ON c.attempt_id=t.id ORDER BY t.id`)).rows
      const old=await history()
      assert.equal(old.length,12)
      const extend={kind:'EXTEND',expectedTotal:10,additionalSlots:5}
      const fresh={kind:'NEW',expectedTotal:2,resultVisibility:'SCORES_ONLY',
        schedule:{mode:'afterCompletion',total:5,firstDate:b.today,timeZone:'UTC',earlyOpeningDays:0,intervalDays:3}}
      const preview=async(f:typeof a,input:object)=>{
        const r=await request(path(f)+'preview',input,headers(f))
        assert.equal(r.status,200)
        assert.match(r.data.previewHash,/^[a-f0-9]{64}$/)
        return r.data
      }
      const confirm=(f:typeof a,input:object)=>request(path(f)+'confirm',input,headers(f))
      assert.equal((await request(path(a)+'preview',extend,headers(b))).status,404)
      assert.equal((await request(path(a)+'preview',extend,{Cookie:'pf_client_session='+a.token})).status,401)
      assert.equal((await request(path(a)+'preview',extend,{...headers(a),Origin:'https://invalid.example'})).status,403)
      assert.equal((await request(path(a)+'preview',{...extend,additionalSlots:0})).status,422)
      assert.equal((await request(path(a)+'preview',{...extend,owner:a.owner.id})).status,422)
      const p=await preview(a,extend)
      assert.equal(p.total,15)
      assert.equal(p.nextPlannedDate,addCalendarDays(a.today,1))
      assert.equal((await db.query('SELECT * FROM client_test_continuations')).rowCount,0)
      assert.equal((await db.query('SELECT * FROM client_test_occurrences')).rowCount,12)
      const body={...extend,previewHash:p.previewHash,clientRequestId:randomUUID()}
      assert.equal((await confirm(a,{...body,additionalSlots:3})).status,409)
      const both=await Promise.all([confirm(a,body),confirm(a,body)])
      assert.deepEqual(both.map(r=>r.status).sort(),[200,201])
      assert.deepEqual(both[0]!.data,both[1]!.data)
      assert.deepEqual(both[0]!.data,{kind:'EXTEND',sourceAssignmentId:a.assignment.id,assignmentId:a.assignment.id,previousTotal:10,total:15})
      assert.equal((await confirm(a,{...body,clientRequestId:randomUUID()})).status,409)
      const replay=await request(root(a),a.input)
      assert.equal(replay.status,200)
      assert.equal(replay.data.originalTotal,10)
      assert.equal(replay.data.assignment.schedule.total,15)
      const series=await assignmentService(db).listClientOccurrences(a.token,a.clientId,a.membership,a.assignment.id)
      assert.deepEqual([series.items.filter(i=>i.status==='SUBMITTED').length,series.items.length],[10,11])
      assert.equal(series.items[10]?.plannedDate,p.nextPlannedDate)
      await assert.rejects(db.query('UPDATE client_test_assignments SET total_slots=16 WHERE id=$1',[a.assignment.id]),{code:'23514'})
      const stale=await preview(b,fresh)
      await db.query('BEGIN')
      const targetStageId=b.protocol.stages[1]!.id
      await stageTransitionService(db).confirm(b.ownerToken,b.owner.id,b.card,{clientRequestId:randomUUID(),targetStageId,expectedStageRevision:1})
      await db.query('COMMIT')
      assert.equal((await confirm(b,{...fresh,previewHash:stale.previewHash,clientRequestId:randomUUID()})).status,409)
      const create={...fresh,previewHash:(await preview(b,fresh)).previewHash,clientRequestId:randomUUID()}
      const competing={...create,clientRequestId:randomUUID()}
      const race=await Promise.all([confirm(b,create),confirm(b,competing)])
      assert.deepEqual(race.map(r=>r.status).sort(),[201,409])
      const winner=race[0]!.status===201?create:competing
      const retry=await confirm(b,winner)
      assert.equal(retry.status,200)
      assert.deepEqual(retry.data,race.find(r=>r.status===201)!.data)
      const id=race.find(r=>r.status===201)!.data.assignmentId
      assert.notEqual(id,b.assignment.id)
      const createdRow=(await db.query('SELECT stage_id,test_version_id,total_slots,result_visibility FROM client_test_assignments WHERE id=$1',[id])).rows[0]
      assert.ok(b.assignment.source.kind==='BUILT_IN')
      assert.deepEqual(createdRow,{stage_id:targetStageId,test_version_id:b.assignment.source.versionId,total_slots:5,result_visibility:'SCORES_ONLY'})
      assert.equal((await db.query('SELECT * FROM client_test_attempts WHERE assignment_id=$1',[id])).rowCount,0)
      assert.equal((await db.query('SELECT * FROM client_test_assignments')).rowCount,3)
      assert.equal((await db.query('SELECT * FROM client_test_continuations')).rowCount,2)
      assert.deepEqual(await history(),old)
      await db.query('BEGIN')
      await a.completeNext()
      const c=await completedSeries(db,'calendar',2)
      await db.query('COMMIT')
      const next=await assignmentService(db).listClientOccurrences(a.token,a.clientId,a.membership,a.assignment.id)
      assert.deepEqual([next.items.filter(i=>i.status==='SUBMITTED').length,next.items.length],[11,12])
      const calendar={...extend,expectedTotal:2,additionalSlots:3}
      const calendarPreview=await preview(c,calendar)
      assert.equal(calendarPreview.nextPlannedDate,addCalendarDays(c.today,2))
      const calendarRequest={...calendar,previewHash:calendarPreview.previewHash,clientRequestId:randomUUID()}
      assert.equal((await confirm(c,calendarRequest)).status,201)
      const slots=await assignmentService(db).listClientOccurrences(c.token,c.clientId,c.membership,c.assignment.id)
      assert.deepEqual(slots.items.map(item=>item.plannedDate),[null,null,addCalendarDays(c.today,2)])
      assert.equal(slots.items.filter(i=>i.status==='SUBMITTED').length,2)
      await db.query('BEGIN')
      await c.completeNext()
      await db.query('COMMIT')
      assert.equal((await confirm(c,calendarRequest)).status,200)
      assert.equal((await request('/auth/lock',{})).status,200)
      assert.equal((await confirm(a,body)).status,423)
      assert.equal((await request(path(a)+'preview',extend)).status,423)
    }finally{
      await db.query('ROLLBACK')
      db.release()
    }
  }finally{
    if(server.listening)await new Promise<void>(resolve=>server.close(()=>resolve()))
    await auditService.flush()
    await Promise.all([pool.end(),auditPool.end()])
    if(created){
      assert.match(schema,/^continuation_[a-f0-9]{32}$/)
      await admin.query('DROP SCHEMA '+schema+' CASCADE')
    }
    await admin.end()
  }
})
