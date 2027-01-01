import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {createServer,type Server} from 'node:http'
import {before,after,test} from 'node:test'
import type {PoolClient} from 'pg'
import {app,createApp} from '../src/app.js'
import {pool} from '../src/db/pool.js'
import {auditPool,auditService} from '../src/modules/audit/audit.service.js'
import {newSessionToken,hashSessionToken} from '../src/modules/auth/session.js'
import {testTemplateRepository,type TestTemplateDraft,type PublishedTestTemplate} from '../src/modules/test-templates/test-template.repository.js'
import type {CatalogTransactionRunner} from '../src/modules/test-templates/test-template.routes.js'
import {externalHttpsUrl} from '../src/modules/test-templates/test-template.schemas.js'

const psychPath='/api/v1/psychologist/test-templates',adminPath='/api/v1/admin/test-templates',extPath='/api/v1/psychologist/external-test-links'
const origin=process.env.APP_ORIGIN??''
type Fixture={id:string;token:string;role:'PSYCHOLOGIST'|'ADMIN'}
let client:PoolClient|undefined,server:Server|undefined,realServer:Server|undefined,base='',realBase=''
let admin:Fixture,admin2:Fixture,owner:Fixture,other:Fixture,shared:PublishedTestTemplate,sharedV2:PublishedTestTemplate,personal:PublishedTestTemplate,copied:TestTemplateDraft
let deletionOwner:Fixture,deletionOther:Fixture,deletionAdmin:Fixture
const fixtures:Fixture[]=[]
let queue=Promise.resolve()
const ids=new Set<string>()

function config(){
  assert.equal(process.env.NODE_ENV,'test')
  const u=new URL(process.env.DATABASE_URL??'')
  assert.ok(['postgres:','postgresql:'].includes(u.protocol)&&['localhost','127.0.0.1','[::1]'].includes(u.hostname))
  assert.equal(u.port,'5432');assert.equal(u.username,'flow_test_app');assert.equal(u.pathname,'/phychology_flow_test')
  assert.equal(u.search,'');assert.equal(u.hash,'');assert.ok(origin)
}
async function identity(c:PoolClient){
  assert.deepEqual((await c.query('SELECT current_database() db,current_user AS role')).rows[0],{db:'phychology_flow_test',role:'flow_test_app'})
}
async function fixture(c:PoolClient,role:Fixture['role']){
  const id=randomUUID(),token=newSessionToken(),email='catalog-http-'+id+'@example.test'
  if(role==='ADMIN'){
    await c.query("INSERT INTO admin_accounts(id,email_normalized,display_name,password_hash) VALUES($1,$2,'Synthetic catalog admin','not-a-login-hash')",[id,email])
    await c.query("INSERT INTO admin_sessions(id,admin_id,token_hash,expires_at) VALUES($1,$2,$3,now()+interval '1 hour')",[randomUUID(),id,hashSessionToken(token)])
  }else{
    await c.query("INSERT INTO users(id,email_normalized,display_name,password_hash) VALUES($1,$2,'Synthetic catalog psychologist','not-a-login-hash')",[id,email])
    await c.query("INSERT INTO auth_sessions(id,user_id,token_hash,expires_at) VALUES($1,$2,$3,now()+interval '1 hour')",[randomUUID(),id,hashSessionToken(token)])
  }
  const item={id,token,role};fixtures.push(item);return item
}
async function listen(s:Server){
  await new Promise<void>((resolve,reject)=>{s.once('error',reject);s.listen(0,'127.0.0.1',resolve)})
  const address=s.address();assert.ok(address&&typeof address!=='string');return 'http://127.0.0.1:'+address.port
}
const rollbackOnly:CatalogTransactionRunner=work=>{
  const result=queue.then(async()=>{
    assert.ok(client)
    await client.query('SAVEPOINT catalog_request')
    try{const result=await work(testTemplateRepository(client));await client.query('RELEASE SAVEPOINT catalog_request');return result}
    catch(error){await client.query('ROLLBACK TO SAVEPOINT catalog_request');await client.query('RELEASE SAVEPOINT catalog_request');throw error}
  })
  queue=result.then(()=>undefined,()=>undefined);return result
}
before(async()=>{
  config();client=await pool.connect();await identity(client)
  const counts=await client.query('SELECT (SELECT count(*)::int FROM test_templates) templates,(SELECT count(*)::int FROM external_test_links) links')
  assert.deepEqual(counts.rows[0],{templates:0,links:0})
  await client.query('BEGIN')
  admin=await fixture(client,'ADMIN');admin2=await fixture(client,'ADMIN');owner=await fixture(client,'PSYCHOLOGIST');other=await fixture(client,'PSYCHOLOGIST')
  deletionOwner=await fixture(client,'PSYCHOLOGIST');deletionOther=await fixture(client,'PSYCHOLOGIST');deletionAdmin=await fixture(client,'ADMIN')
  await client.query('COMMIT')
  await client.query('BEGIN')
  server=createServer(createApp(undefined,rollbackOnly));base=await listen(server)
  realServer=createServer(app);realBase=await listen(realServer)
})
after(async()=>{
  try{
    for(const running of [server,realServer])if(running?.listening)await new Promise<void>((resolve,reject)=>running.close(e=>e?reject(e):resolve()))
    await queue
    if(client){
      await client.query('ROLLBACK');await identity(client);await auditService.flush()
      await client.query('BEGIN')
      try{
        const users=fixtures.filter(f=>f.role==='PSYCHOLOGIST').map(f=>f.id),admins=fixtures.filter(f=>f.role==='ADMIN').map(f=>f.id)
        if(ids.size)await client.query('DELETE FROM audit_logs WHERE request_id=ANY($1::uuid[])',[[...ids]])
        if(users.length){await client.query('DELETE FROM auth_sessions WHERE user_id=ANY($1::uuid[])',[users]);await client.query('DELETE FROM users WHERE id=ANY($1::uuid[])',[users])}
        if(admins.length){await client.query('DELETE FROM admin_sessions WHERE admin_id=ANY($1::uuid[])',[admins]);await client.query('DELETE FROM admin_accounts WHERE id=ANY($1::uuid[])',[admins])}
        await client.query('COMMIT')
      }catch(error){await client.query('ROLLBACK');throw error}
    }
  }finally{client?.release();await Promise.all([pool.end(),auditPool.end()])}
})

async function request(path:string,actor?:Fixture,method='GET',body?:unknown,expected?:string|null,options:{origin?:string;type?:string;raw?:string;server?:string}={}){
  const headers=new Headers()
  if(actor){
    const adminActor=actor.role==='ADMIN'
    headers.set('Cookie',(adminActor?'pf_admin_session':'pf_session')+'='+actor.token)
    if(expected!==null)headers.set(adminActor?'X-Expected-Admin-Id':'X-Expected-Psychologist-Id',expected??actor.id)
  }
  if(!['GET','HEAD'].includes(method)){headers.set('Origin',options.origin??origin);headers.set('Content-Type',options.type??'application/json')}
  const response=await fetch((options.server??base)+path,{method,headers,body:['GET','HEAD'].includes(method)?undefined:(options.raw??JSON.stringify(body))})
  const id=response.headers.get('X-Request-Id');assert.match(id??'',/^[a-f0-9-]{36}$/);if(id)ids.add(id)
  assert.equal(response.headers.get('Cache-Control'),'no-store')
  return response
}
async function response<T>(promise:Promise<Response>,status:number):Promise<T>{
  const res=await promise;assert.equal(res.status,status);return await res.json() as T
}
async function denied(promise:Promise<Response>,status:number,code:string){
  const result=await response<{error:{code:string}}>(promise,status);assert.equal(result.error.code,code)
}
const draft=async(promise:Promise<Response>,status=200)=>(await response<{draft:TestTemplateDraft}>(promise,status)).draft
const published=async(promise:Promise<Response>,status=200)=>(await response<{template:PublishedTestTemplate}>(promise,status)).template
const list=async(path:string,actor:Fixture)=>(await response<{items:Array<{templateId:string;versionId?:string;questionCount:number;copyAllowed:boolean}>;page:number;limit:number;total:number}>(request(path,actor),200))
const saveBody=(d:TestTemplateDraft,content:Partial<Pick<TestTemplateDraft,'title'|'author'|'instructions'|'questions'>>={})=>({
  expectedRevision:d.revision,expectedBaseVersionId:d.baseVersionId,title:d.title,author:d.author,instructions:d.instructions,questions:d.questions,...content,
})
const submitBody=(d:TestTemplateDraft)=>({expectedRevision:d.revision,expectedBaseVersionId:d.baseVersionId})
const blankQuestions=()=>[
  {id:randomUUID(),type:'TEXT' as const,prompt:'',required:false},
  {id:randomUUID(),type:'SINGLE_CHOICE' as const,prompt:'Example choice',required:true,options:[' Red ','Red']},
  {id:randomUUID(),type:'NUMBER' as const,prompt:'Example number',required:false,min:10,max:0},
]
const validQuestions=()=>[
  {id:randomUUID(),type:'TEXT' as const,prompt:'  Example text  ',required:false},
  {id:randomUUID(),type:'SINGLE_CHOICE' as const,prompt:'Example choice',required:true,options:[' Red ',' Blue ']},
  {id:randomUUID(),type:'NUMBER' as const,prompt:'Example number',required:false,min:0,max:10},
]
test('roles, expected account IDs, Origin and query/body boundaries fail closed',async()=>{
  await denied(request(psychPath),401,'UNAUTHENTICATED')
  await denied(request(psychPath,admin),401,'UNAUTHENTICATED')
  await denied(request(adminPath,owner),401,'UNAUTHENTICATED')
  await denied(request(psychPath,owner,'GET',undefined,null),409,'SESSION_CHANGED')
  await denied(request(psychPath,other,'POST',{},owner.id),409,'SESSION_CHANGED')
  const beforeTouch=(await client!.query('SELECT last_activity_at::text AS value FROM admin_sessions WHERE admin_id=$1',[admin.id])).rows[0].value
  await denied(request(adminPath,admin,'GET',undefined,owner.id),409,'SESSION_CHANGED')
  assert.equal((await client!.query('SELECT last_activity_at::text AS value FROM admin_sessions WHERE admin_id=$1',[admin.id])).rows[0].value,beforeTouch)
  await denied(request(psychPath+'/drafts',owner,'POST',{},owner.id,{origin:'https://foreign.example.org'}),403,'ORIGIN_FORBIDDEN')
  for(const query of ['?page=0','?limit=51','?page=1&page=2','?scope=GLOBAL','?__proto__=x'])
    await denied(request(psychPath+query,owner),422,'VALIDATION_ERROR')
  await denied(request(adminPath+'/drafts',admin,'POST',{}),422,'VALIDATION_ERROR')
  await denied(request(psychPath+'/drafts',owner,'POST',{copyAllowed:true}),422,'VALIDATION_ERROR')
  await denied(request(psychPath+'/drafts',owner,'POST',{scope:'GLOBAL'}),422,'VALIDATION_ERROR')
  await denied(request(psychPath+'/drafts',owner,'POST',{},owner.id,{type:'text/plain'}),415,'UNSUPPORTED_MEDIA_TYPE')
  await denied(request(psychPath+'/drafts',owner,'POST',{},owner.id,{raw:'{bad'}),400,'INVALID_JSON')
  await denied(request(psychPath+'/drafts',owner,'POST',{x:'a'.repeat(270_000)}),413,'PAYLOAD_TOO_LARGE')
  const actual=await response<{items:unknown[];total:number}>(request(psychPath,owner,'GET',undefined,owner.id,{server:realBase}),200)
  assert.deepEqual(actual.items,[]);assert.equal(actual.total,0)
})

test('admin persists incomplete shared draft, validates publish completeness, keeps it hidden until publication',async()=>{
  let d=await draft(request(adminPath+'/drafts',admin,'POST',{copyAllowed:false}),201)
  assert.equal(d.scope,'GLOBAL');assert.equal(d.revision,1);assert.equal(d.baseVersionId,null);assert.equal(d.title,'');assert.equal(d.author,'');assert.equal(d.instructions,'');assert.deepEqual(d.questions,[])
  const p=adminPath+'/'+d.templateId+'/draft'
  assert.equal((await list(psychPath,owner)).total,0)
  assert.equal((await list(psychPath+'/drafts',owner)).total,0)
  await denied(request(psychPath+'/'+d.templateId+'/draft',owner),404,'NOT_FOUND')
  const policy=await response<{templateId:string;copyAllowed:boolean}>(request(adminPath+'/'+d.templateId+'/copy-policy',admin,'PATCH',{copyAllowed:true}),200)
  assert.deepEqual(policy,{templateId:d.templateId,copyAllowed:true})
  await denied(request(p+'/publish',admin,'POST',submitBody(d)),422,'VALIDATION_ERROR')
  const incomplete=blankQuestions()
  d=await draft(request(p,admin,'PATCH',saveBody(d,{title:'Incomplete',questions:incomplete})))
  assert.equal(d.revision,2);assert.deepEqual(d.questions,incomplete)
  assert.deepEqual(await draft(request(p,admin)),d)
  await denied(request(p+'/publish',admin,'POST',submitBody(d)),422,'VALIDATION_ERROR')
  await denied(request(p,admin,'PATCH',{...saveBody(d),expectedRevision:1}),409,'DRAFT_CONFLICT')
  const duplicate=[{id:randomUUID(),type:'TEXT',prompt:'A',required:true},{id:'',type:'TEXT',prompt:'B',required:true}]
  duplicate[1].id=duplicate[0].id.toUpperCase()
  await denied(request(p,admin,'PATCH',{...saveBody(d),questions:duplicate}),422,'VALIDATION_ERROR')
  await denied(request(p,admin,'PATCH',{...saveBody(d),questions:[{id:randomUUID(),type:'TEXT',prompt:'x',required:true,score:5}]}),422,'VALIDATION_ERROR')
  await denied(request(p,admin,'PATCH',{...saveBody(d),questions:[{id:randomUUID(),type:'NUMBER',prompt:'x',required:true,min:2_000_000,max:null}]}),422,'VALIDATION_ERROR')
  d=await draft(request(p,admin,'PATCH',saveBody(d,{title:' A Shared example ',author:' Author ',instructions:'Example only',questions:validQuestions()})))
  const snapshot=await list(adminPath+'/drafts',admin);assert.equal(snapshot.total,1);assert.equal(snapshot.items[0].questionCount,3)
  shared=await published(request(p+'/publish',admin,'POST',submitBody(d)),201)
  assert.equal(shared.title,'A Shared example');assert.equal(shared.author,'Author');assert.equal(shared.kind,'UNSCORED');assert.equal(shared.versionNumber,1)
  assert.equal(shared.questions[0].prompt,'Example text');assert.equal(shared.questions[1].type,'SINGLE_CHOICE')
  if(shared.questions[1].type==='SINGLE_CHOICE')assert.deepEqual(shared.questions[1].options,['Red','Blue'])
  assert.equal((await list(adminPath+'/drafts',admin)).total,0)
  await denied(request(p,admin),404,'NOT_FOUND')
  assert.equal((await list(psychPath,owner)).total,1)
  const {scoringPlan:ignoredPlan,...publicShared}=shared
  assert.equal(ignoredPlan,null)
  assert.deepEqual(await published(request(psychPath+'/versions/'+shared.versionId,owner)),publicShared)
})

test('personal ownership, revisions and ABA generation checks preserve old versions',async()=>{
  let d=await draft(request(psychPath+'/drafts',owner,'POST',{}),201)
  const p=psychPath+'/'+d.templateId+'/draft',oldGen=saveBody(d,{title:'Stale overwrite',questions:validQuestions()})
  assert.equal(d.scope,'PERSONAL');assert.equal(d.copyAllowed,false)
  await denied(request(psychPath+'/'+d.templateId+'/draft',other),404,'NOT_FOUND')
  await denied(request(adminPath+'/'+d.templateId+'/draft',admin),404,'NOT_FOUND')
  d=await draft(request(p,owner,'PATCH',saveBody(d,{title:'B Personal example',questions:validQuestions()})))
  personal=await published(request(p+'/publish',owner,'POST',submitBody(d)),201)
  assert.equal((await list(psychPath,other)).total,1)
  await denied(request(psychPath+'/versions/'+personal.versionId,other),404,'NOT_FOUND')
  await denied(request(adminPath+'/versions/'+personal.versionId,admin),404,'NOT_FOUND')
  const next=await draft(request(p,owner,'POST',{expectedVersionId:personal.versionId}),201)
  assert.equal(next.revision,d.revision+1);assert.equal(next.baseVersionId,personal.versionId);assert.deepEqual(next.questions,personal.questions)
  await denied(request(p,owner,'PATCH',oldGen),409,'DRAFT_CONFLICT')
  await denied(request(p+'/publish',owner,'POST',{expectedRevision:1,expectedBaseVersionId:null}),409,'DRAFT_CONFLICT')
  assert.deepEqual(await draft(request(p,owner)),next)
  await denied(request(p,owner,'POST',{expectedVersionId:personal.versionId}),409,'DRAFT_EXISTS')
  const changed=await draft(request(p,owner,'PATCH',saveBody(next,{title:'B Revised personal'})))
  const newer=await published(request(p+'/publish',owner,'POST',submitBody(changed)),201)
  assert.equal(newer.versionNumber,2);assert.notEqual(newer.versionId,personal.versionId)
  assert.deepEqual(await published(request(psychPath+'/versions/'+personal.versionId,owner)),personal)
  await denied(request(p,owner,'POST',{expectedVersionId:personal.versionId}),409,'VERSION_CONFLICT')
  const page1=await list(psychPath+'?page=1&limit=1',owner)
  const empty=await list(psychPath+'?page=3&limit=1',owner)
  assert.equal(page1.total,2);assert.equal(page1.items[0].versionId,shared.versionId);assert.equal(empty.total,2);assert.deepEqual(empty.items,[])
})

test('copy uses exact global version, current policy, independent editable draft and no automatic publish',async()=>{
  const p=adminPath+'/'+shared.templateId+'/draft'
  let d=await draft(request(p,admin,'POST',{expectedVersionId:shared.versionId}),201)
  d=await draft(request(p,admin,'PATCH',saveBody(d,{title:'A Revised shared'})))
  sharedV2=await published(request(p+'/publish',admin,'POST',submitBody(d)),201)
  const copyPath=psychPath+'/versions/'+shared.versionId+'/copy'
  copied=await draft(request(copyPath,owner,'POST',{}),201)
  assert.equal(copied.scope,'PERSONAL');assert.equal(copied.revision,1);assert.equal(copied.baseVersionId,null)
  assert.equal(copied.sourceVersionId,shared.versionId);assert.equal(copied.title,shared.title)
  assert.notEqual(copied.templateId,shared.templateId)
  assert.deepEqual(copied.questions.map(({id:_,...question})=>question),shared.questions.map(({id:_,...question})=>question))
  assert.ok(copied.questions.every(q=>!shared.questions.some(o=>o.id===q.id)))
  assert.equal((await list(psychPath,owner)).total,2)
  assert.equal((await list(psychPath+'/drafts',owner)).total,1)
  await denied(request(psychPath+'/'+copied.templateId+'/draft',other),404,'NOT_FOUND')
  await denied(request(adminPath+'/'+copied.templateId+'/draft',admin),404,'NOT_FOUND')
  await response(request(adminPath+'/'+shared.templateId+'/copy-policy',admin,'PATCH',{copyAllowed:false}),200)
  await denied(request(copyPath,owner,'POST',{}),404,'NOT_FOUND')
  await denied(request(psychPath+'/versions/'+sharedV2.versionId+'/copy',owner,'POST',{}),404,'NOT_FOUND')
  const historic=await published(request(psychPath+'/versions/'+shared.versionId,owner))
  assert.equal(historic.copyAllowed,false);assert.equal(historic.title,shared.title)
  const cp=psychPath+'/'+copied.templateId+'/draft'
  const edited=await draft(request(cp,owner,'PATCH',saveBody(copied,{title:'Independent copy'})))
  const own=await published(request(cp+'/publish',owner,'POST',submitBody(edited)),201)
  assert.equal(own.sourceVersionId,shared.versionId);assert.equal(own.title,'Independent copy')
  assert.equal((await published(request(psychPath+'/versions/'+sharedV2.versionId,owner))).title,'A Revised shared')
})

test('external HTTPS references are metadata only with strict safe URL checks and owner-only list',async()=>{
  const invalid=['http://example.org/','javascript:alert(1)','https://127.0.0.1/x','https://[::1]/','https://localhost/','https://router.home.arpa/','https://abc.private/','https://@example.org/','https://u:p@example.org/','https://example.org/?secret=x','https://example.org/?','https://exa mple.org/','https://%65xample.org/','https://example.org\\path','https://example.org/\u0000']
  for(const url of invalid){assert.equal(externalHttpsUrl(url),null);await denied(request(extPath,owner,'POST',{title:'Example',url,sourceNote:''}),422,'VALIDATION_ERROR')}
  const created=await response<{link:{id:string;title:string;url:string;sourceNote:string}}>(request(extPath,owner,'POST',{title:'Neutral external reference',url:'https://nonexistent.example.org/form#start',sourceNote:'Synthetic metadata only'}),201)
  assert.equal(created.link.url,'https://nonexistent.example.org/form#start')
  const own=await response<{items:unknown[];total:number}>(request(extPath,owner),200)
  assert.deepEqual(own.items,[created.link]);assert.equal(own.total,1)
  const stranger=await response<{items:unknown[];total:number}>(request(extPath,other),200)
  assert.deepEqual(stranger.items,[]);assert.equal(stranger.total,0)
  await denied(request(extPath,admin),401,'UNAUTHENTICATED')
})

test('PostgreSQL guards reject published edits/deletion and copying a revoked source directly',async()=>{
  const c=client!;async function rejectSql(sql:string,args:unknown[]){
    await c.query('SAVEPOINT expected_sql')
    try{await assert.rejects(c.query(sql,args),error=>typeof error==='object'&&error!==null&&'code'in error&&error.code==='23514')}
    finally{await c.query('ROLLBACK TO SAVEPOINT expected_sql');await c.query('RELEASE SAVEPOINT expected_sql')}
  }
  await rejectSql("UPDATE test_template_versions SET title='Tampered' WHERE id=$1",[shared.versionId])
  await rejectSql('DELETE FROM test_template_versions WHERE id=$1',[sharedV2.versionId])
  await rejectSql("UPDATE test_templates SET scope='PERSONAL',created_by_admin_id=NULL,owner_psychologist_id=$2 WHERE id=$1",[shared.templateId,owner.id])
  await rejectSql("INSERT INTO test_templates(id,scope,owner_psychologist_id,source_version_id) VALUES($1,'PERSONAL',$2,$3)",[randomUUID(),owner.id,shared.versionId])
  await rejectSql("INSERT INTO test_template_versions(id,template_id,version_number,title,questions) VALUES($1,$2,99,'Empty','[]'::jsonb)",[randomUUID(),shared.templateId])
})

test('scoring author scope, CAS preview, snapshots, immutable publication and allowed whole copy',async()=>{
  const q=validQuestions()
  const choice=q.find(x=>x.type==='SINGLE_CHOICE')!
  const number=q.find(x=>x.type==='NUMBER')!
  const scaleId=randomUUID()
  const scoringPlan={schemaVersion:1 as const,scales:[{id:scaleId,aggregation:'SUM' as const,terms:[
    {questionId:choice.id,kind:'SINGLE_CHOICE' as const,reverse:false,coefficientMilli:1000,optionSnapshot:['Red','Blue'],pointsMilli:[0,2000]},
    {questionId:number.id,kind:'NUMBER' as const,reverse:false,coefficientMilli:1000,min:0,max:10},
  ]}]}
  let d=await draft(request(adminPath+'/drafts',admin,'POST',{copyAllowed:false}),201)
  const p=adminPath+'/'+d.templateId+'/draft'
  const legacy=await draft(request(p,admin2))
  assert.equal('scoringPlan' in legacy,false)
  await denied(request(p,admin2,'PATCH',{...saveBody(d,{title:'Synthetic scored',questions:q}),scoringPlan}),403,'FORBIDDEN')
  d=await draft(request(p,admin,'PATCH',{...saveBody(d,{title:'Synthetic scored',questions:q}),scoringPlan}))
  assert.equal(d.kind,'SCORED');assert.deepEqual(d.scoringPlan,scoringPlan)
  await denied(request(p,admin2),404,'NOT_FOUND')
  await denied(request(p+'/scoring-preview',admin2,'POST',{...submitBody(d),answers:[]}),404,'NOT_FOUND')
  await denied(request(p+'/scoring-preview',owner,'POST',{...submitBody(d),answers:[]}),401,'UNAUTHENTICATED')
  await denied(request(p+'/scoring-preview',admin,'POST',{...submitBody(d),expectedRevision:d.revision-1,answers:[]}),409,'DRAFT_CONFLICT')
  const result=await response(request(p+'/scoring-preview',admin,'POST',{...submitBody(d),answers:[
    {questionId:choice.id,type:'SINGLE_CHOICE',value:1},{questionId:number.id,type:'NUMBER',value:0}
  ]}),200)
  assert.deepEqual(result,{kind:'SCORED',scales:[{scaleId,aggregation:'SUM',status:'COMPLETE',value:'2.00',missingQuestionIds:[]}]})
  assert.deepEqual(await draft(request(p,admin)),d)
  const reordered=q.map(item=>item.type==='SINGLE_CHOICE'?{...item,options:[...item.options].reverse()}:item)
  await denied(request(p,admin,'PATCH',saveBody(d,{questions:reordered})),422,'VALIDATION_ERROR')
  await response(request(adminPath+'/'+d.templateId+'/copy-policy',admin,'PATCH',{copyAllowed:true}),200)
  await denied(request(p+'/publish',admin,'POST',submitBody(d)),409,'SCORING_COPY_CONFIRMATION_REQUIRED')
  const v=await published(request(p+'/publish',admin,'POST',{...submitBody(d),confirmScoringCopyAllowed:true}),201)
  assert.equal(v.kind,'SCORED');assert.deepEqual(v.scoringPlan,{...scoringPlan,templateVersionId:v.versionId})
  const publicView=await published(request(psychPath+'/versions/'+v.versionId,owner))
  assert.equal('scoringPlan' in publicView,false)
  assert.equal('scoringPlan' in await published(request(adminPath+'/versions/'+v.versionId,admin2)),false)
  await denied(request(adminPath+'/'+d.templateId+'/draft',admin2,'POST',{expectedVersionId:v.versionId}),404,'NOT_FOUND')
  await denied(request(adminPath+'/'+d.templateId+'/copy-policy',admin2,'PATCH',{copyAllowed:true}),403,'FORBIDDEN')
  await response(request(adminPath+'/'+d.templateId+'/copy-policy',admin,'PATCH',{copyAllowed:false}),200)
  await denied(request(psychPath+'/versions/'+v.versionId+'/copy',owner,'POST',{}),404,'NOT_FOUND')
  await response(request(adminPath+'/'+d.templateId+'/copy-policy',admin,'PATCH',{copyAllowed:true}),200)
  const copy=await draft(request(psychPath+'/versions/'+v.versionId+'/copy',owner,'POST',{}),201)
  assert.equal(copy.kind,'SCORED');assert.ok(copy.scoringPlan)
  assert.equal('templateVersionId' in copy.scoringPlan,false)
  const copiedIds=new Set(copy.questions.map(item=>item.id))
  assert.ok(copy.scoringPlan.scales[0].terms.every(item=>copiedIds.has(item.questionId)&&item.questionId!==choice.id&&item.questionId!==number.id))
  const original=await published(request(adminPath+'/versions/'+v.versionId,admin))
  assert.deepEqual(original.scoringPlan,v.scoringPlan)
  await client!.query('SAVEPOINT scoring_immutable')
  try{await assert.rejects(client!.query('UPDATE test_template_versions SET scoring_plan=NULL WHERE id=$1',[v.versionId]))}
  finally{await client!.query('ROLLBACK TO SAVEPOINT scoring_immutable');await client!.query('RELEASE SAVEPOINT scoring_immutable')}
})

test('authenticated write limiter is actor-keyed and leaves GET unaffected',async()=>{
  let limited=false
  for(let i=0;i<=120;i++){
    const res=await request(psychPath+'/drafts',other,'POST',{invalid:true})
    if(res.status===429){assert.equal((await res.json()).error.code,'RATE_LIMITED');limited=true;break}
    assert.equal(res.status,422)
  }
  assert.ok(limited)
  assert.equal((await request(psychPath,other)).status,200)
  assert.equal((await request(psychPath+'/drafts',owner,'POST',{invalid:true})).status,422)
})


test('OpenAPI records both roles, generation precondition, question union and copy response',async()=>{
  const doc=await response<{paths:Record<string,Record<string,{security:unknown;parameters:Array<{name:string;required:boolean}>;responses:Record<string,unknown>}>>;components:{schemas:Record<string,{required?:string[];oneOf?:unknown[]}>}}>(request('/api/docs/openapi.json'),200)
  for(const rolePath of [adminPath,psychPath]){
    const adminRole=rolePath===adminPath
    for(const [url,method] of [[rolePath,'get'],[rolePath+'/drafts','post'],[rolePath+'/{templateId}/draft','patch'],[rolePath+'/{templateId}/draft/publish','post']]){
      const op=doc.paths[url][method]
      assert.deepEqual(op.security,[adminRole?{adminCookie:[]}:{PfSession:[]}])
      assert.ok(op.parameters.some(p=>p.name===(adminRole?'X-Expected-Admin-Id':'X-Expected-Psychologist-Id')&&p.required))
      assert.ok(op.responses['409'])
    }
  }
  assert.ok(doc.components.schemas.SaveTestDraftRequest.required?.includes('expectedBaseVersionId'))
  assert.ok(doc.components.schemas.PublishTestDraftRequest.required?.includes('expectedBaseVersionId'))
  assert.equal(doc.components.schemas.TestDraftQuestion.oneOf?.length,3)
  assert.deepEqual(doc.components.schemas.TestCopyPolicyResponse.required,['templateId','copyAllowed'])
})

test('concurrent draft saves serialize in PostgreSQL and reject the stale CAS after first commit',async()=>{
  // Only a mutable unpublished draft is committed for this race. Clean the
  // exact generated draft/template ID; no published fixture is committed.
  const coordinator=await pool.connect(),first=await pool.connect(),second=await pool.connect()
  let templateId:string|undefined
  let pending:Promise<PromiseSettledResult<TestTemplateDraft>>|undefined
  try{
    await identity(coordinator);await identity(first);await identity(second)
    const actor={role:'PSYCHOLOGIST' as const,id:owner.id}
    await coordinator.query('BEGIN')
    const initial=await testTemplateRepository(coordinator).createBlankDraft(actor)
    templateId=initial.templateId
    await coordinator.query('COMMIT')
    const pid=(await second.query<{pid:number}>('SELECT pg_backend_pid() pid')).rows[0].pid
    await first.query('BEGIN');await second.query('BEGIN')
    await second.query("SET LOCAL lock_timeout='5s'")
    const a=await testTemplateRepository(first).saveDraft(actor,templateId,saveBody(initial,{title:'First writer'}))
    assert.equal(a.revision,2)
    pending=testTemplateRepository(second).saveDraft(actor,templateId,saveBody(initial,{title:'Stale writer'})).then(
      value=>({status:'fulfilled',value}),reason=>({status:'rejected',reason}),
    )
    let waiting=false
    for(let i=0;i<100;i++){
      if((await coordinator.query('SELECT wait_event_type FROM pg_stat_activity WHERE pid=$1',[pid])).rows[0]?.wait_event_type==='Lock'){waiting=true;break}
      await new Promise(resolve=>setTimeout(resolve,20))
    }
    assert.ok(waiting,'Second writer must wait for the template lock')
    await first.query('COMMIT')
    const result=await pending
    assert.equal(result.status,'rejected')
    if(result.status==='rejected')assert.equal(result.reason.code,'DRAFT_CONFLICT')
    await second.query('ROLLBACK')
    assert.equal((await testTemplateRepository(coordinator).getDraft(actor,templateId)).title,'First writer')
    const current=await testTemplateRepository(coordinator).getDraft(actor,templateId)
    await first.query('BEGIN');await second.query('BEGIN')
    await second.query("SET LOCAL lock_timeout='5s'")
    const deleted=await testTemplateRepository(first).deleteDraft(actor,templateId,submitBody(current))
    assert.equal(deleted.deletedRevision,current.revision)
    pending=testTemplateRepository(second).saveDraft(actor,templateId,saveBody(current,{title:'Late writer after delete'})).then(
      value=>({status:'fulfilled',value}),reason=>({status:'rejected',reason}),
    )
    waiting=false
    for(let i=0;i<100;i++){
      if((await coordinator.query('SELECT wait_event_type FROM pg_stat_activity WHERE pid=$1',[pid])).rows[0]?.wait_event_type==='Lock'){waiting=true;break}
      await new Promise(resolve=>setTimeout(resolve,20))
    }
    assert.ok(waiting,'Late writer must wait for draft deletion')
    await first.query('COMMIT')
    const late=await pending
    assert.equal(late.status,'rejected')
    if(late.status==='rejected')assert.equal(late.reason.code,'NOT_FOUND')
    await second.query('ROLLBACK')
    assert.equal((await coordinator.query('SELECT draft_revision_floor FROM test_templates WHERE id=$1',[templateId])).rows[0].draft_revision_floor,current.revision)
    await assert.rejects(testTemplateRepository(coordinator).getDraft(actor,templateId),{code:'NOT_FOUND'})
  }finally{
    try{
      await first.query('ROLLBACK');await pending;await second.query('ROLLBACK')
      await coordinator.query('ROLLBACK')
      if(templateId){
        await coordinator.query('BEGIN')
        try{
          await coordinator.query('DELETE FROM test_template_drafts WHERE template_id=$1',[templateId])
          await coordinator.query('DELETE FROM test_templates WHERE id=$1 AND owner_psychologist_id=$2',[templateId,owner.id])
          await coordinator.query('COMMIT')
        }catch(error){await coordinator.query('ROLLBACK');throw error}
      }
    }finally{first.release();second.release();coordinator.release()}
  }
})

test('draft deletion is exact scoped CAS; same-base recreation cannot consume stale operations',async()=>{
  const owner=deletionOwner,other=deletionOther,admin=deletionAdmin,admin2=deletionAdmin
  let d=await draft(request(psychPath+'/drafts',owner,'POST',{}),201)
  const p=psychPath+'/'+d.templateId+'/draft'
  await denied(request(p,other,'DELETE',submitBody(d)),404,'NOT_FOUND')
  await denied(request(adminPath+'/'+d.templateId+'/draft',admin,'DELETE',submitBody(d)),404,'NOT_FOUND')
  await denied(request(p,owner,'DELETE',{...submitBody(d),unrelated:true}),422,'VALIDATION_ERROR')
  await denied(request(p+'?delete=all',owner,'DELETE',submitBody(d)),422,'VALIDATION_ERROR')
  await denied(request(p,owner,'DELETE',submitBody(d),owner.id,{origin:'https://foreign.example.org'}),403,'ORIGIN_FORBIDDEN')
  const stale=d
  d=await draft(request(p,owner,'PATCH',saveBody(d,{title:'Synthetic delete scope',questions:validQuestions()})))
  await denied(request(p,owner,'DELETE',submitBody(stale)),409,'DRAFT_CONFLICT')
  const v=await published(request(p+'/publish',owner,'POST',submitBody(d)),201)
  const first=await draft(request(p,owner,'POST',{expectedVersionId:v.versionId}),201)
  assert.equal(first.revision,d.revision+1)
  const receipt=await response<{templateId:string;deletedRevision:number;baseVersionId:string|null;deleted:true}>(request(p,owner,'DELETE',submitBody(first)),200)
  assert.deepEqual(receipt,{templateId:first.templateId,deletedRevision:first.revision,baseVersionId:v.versionId,deleted:true})
  await denied(request(p,owner,'DELETE',submitBody(first)),404,'NOT_FOUND')
  await denied(request(p,owner),404,'NOT_FOUND')
  const next=await draft(request(p,owner,'POST',{expectedVersionId:v.versionId}),201)
  assert.equal(next.baseVersionId,first.baseVersionId);assert.equal(next.revision,first.revision+1)
  await denied(request(p,owner,'DELETE',submitBody(first)),409,'DRAFT_CONFLICT')
  await denied(request(p,owner,'PATCH',saveBody(first,{title:'Stale delete-generation overwrite'})),409,'DRAFT_CONFLICT')
  await denied(request(p+'/publish',owner,'POST',submitBody(first)),409,'DRAFT_CONFLICT')
  await denied(request(p+'/scoring-preview',owner,'POST',{...submitBody(first),answers:[]}),409,'DRAFT_CONFLICT')
  assert.deepEqual(await draft(request(p,owner)),next)
  assert.deepEqual(await published(request(psychPath+'/versions/'+v.versionId,owner)),v)
  assert.equal((await client!.query('SELECT draft_revision_floor FROM test_templates WHERE id=$1',[next.templateId])).rows[0].draft_revision_floor,next.revision)
  await client!.query('SAVEPOINT direct_floor_insert')
  await assert.rejects(client!.query("INSERT INTO test_templates(id,scope,owner_psychologist_id,draft_revision_floor) VALUES($1,'PERSONAL',$2,10)",[randomUUID(),owner.id]),{code:'23514',message:'New template draft revision floor must start at zero'})
  await client!.query('ROLLBACK TO SAVEPOINT direct_floor_insert');await client!.query('RELEASE SAVEPOINT direct_floor_insert')
  await client!.query('SAVEPOINT direct_floor_guard')
  await assert.rejects(client!.query('UPDATE test_templates SET draft_revision_floor=draft_revision_floor+1 WHERE id=$1',[next.templateId]),{code:'23514',message:'Draft revision floor may advance only through draft reservation'})
  await client!.query('ROLLBACK TO SAVEPOINT direct_floor_guard');await client!.query('RELEASE SAVEPOINT direct_floor_guard')
  await client!.query('SAVEPOINT direct_floor_decrease')
  await assert.rejects(client!.query('UPDATE test_templates SET draft_revision_floor=0 WHERE id=$1',[next.templateId]),{code:'23514'})
  await client!.query('ROLLBACK TO SAVEPOINT direct_floor_decrease');await client!.query('RELEASE SAVEPOINT direct_floor_decrease')
  await response(request(p,owner,'DELETE',submitBody(next)),200)
  assert.equal((await client!.query('SELECT draft_revision_floor FROM test_templates WHERE id=$1',[next.templateId])).rows[0].draft_revision_floor,next.revision)
  const blank=await draft(request(psychPath+'/drafts',other,'POST',{}),201)
  await response(request(psychPath+'/'+blank.templateId+'/draft',other,'DELETE',submitBody(blank)),200)
  assert.equal((await client!.query('SELECT count(*)::int n FROM test_templates WHERE id=$1',[blank.templateId])).rows[0].n,1)
  assert.ok(!(await list(psychPath+'/drafts',other)).items.some(x=>x.templateId===blank.templateId))
  assert.ok(!(await list(psychPath,other)).items.some(x=>x.templateId===blank.templateId))
  const global=await draft(request(adminPath+'/drafts',admin2,'POST',{copyAllowed:false}),201)
  const gp=adminPath+'/'+global.templateId+'/draft'
  await denied(request(gp,owner,'DELETE',submitBody(global)),401,'UNAUTHENTICATED')
  assert.deepEqual(await response(request(gp,admin2,'DELETE',submitBody(global)),200),{templateId:global.templateId,deletedRevision:global.revision,baseVersionId:null,deleted:true})
})
