import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {test,afterEach} from 'node:test'
import {getTemplateVersion,previewScoring,publishDraft,verifyTemplateActor,validScoringPlan,canSaveDraft,type TemplateActor,type DraftContent,type ScoringPlan} from '../src/entities/test-template/index.ts'
import {invalidateQuestion,parseMilli,termForQuestion} from '../src/features/manage-test-templates/model/scoringEditor.ts'
import {ProtocolError} from '../src/shared/api/http.ts'
const actor:TemplateActor={role:'PSYCHOLOGIST',id:randomUUID()},versionId=randomUUID(),templateId=randomUUID(),q={id:randomUUID(),type:'SINGLE_CHOICE' as const,prompt:'Synthetic choice',required:false,options:['One','Two']}
const plan:ScoringPlan={schemaVersion:1,scales:[{id:randomUUID(),aggregation:'SUM',terms:[{questionId:q.id,kind:'SINGLE_CHOICE',reverse:false,coefficientMilli:1000,pointsMilli:[0,1000],optionSnapshot:q.options}]}]}
const content:DraftContent={title:'Synthetic',author:'',instructions:'',questions:[q],scoringPlan:plan}
const originalFetch=globalThis.fetch
afterEach(()=>{globalThis.fetch=originalFetch})
test('explicit vector and snapshots prevent silent option shifts; exact zero is a valid point',()=>{
 assert.equal(validScoringPlan(plan,[q]),true)
 const changed={...q,options:['Two','One']}
 assert.equal(validScoringPlan(plan,[changed]),false)
 assert.equal(canSaveDraft(1,null,{...content,questions:[changed]}),false)
 assert.equal(validScoringPlan(invalidateQuestion(plan,q,changed),[changed]),false)
 const replacement=termForQuestion(changed)
 assert.ok(replacement?.kind==='SINGLE_CHOICE')
 assert.equal(replacement.pointsMilli.every(Number.isNaN),true)
 assert.equal(parseMilli('0'),0);assert.equal(parseMilli('-0.250'),-250);assert.equal(parseMilli('-0,250'),-250);assert.ok(Number.isNaN(parseMilli('1,000.2')));assert.ok(Number.isNaN(parseMilli('-')));assert.ok(Number.isNaN(parseMilli('')));assert.equal(parseMilli('-1.125'),-1125);assert.ok(Number.isNaN(parseMilli('1.0001')))
})
test('global non-author must never decode scoring plan; own version pin required',async()=>{
 const base={templateId,scope:'GLOBAL',versionId,versionNumber:1,sourceVersionId:null,copyAllowed:true,kind:'SCORED',title:content.title,author:'',instructions:'',questions:[q],publishedAt:'2026-12-30T10:00:00Z'}
 globalThis.fetch=async()=>new Response(JSON.stringify({template:base}))
 assert.equal((await getTemplateVersion(actor,versionId)).kind,'SCORED')
 globalThis.fetch=async()=>new Response(JSON.stringify({template:{...base,scoringPlan:{...plan,templateVersionId:versionId}}}))
 await assert.rejects(getTemplateVersion(actor,versionId),ProtocolError)
 globalThis.fetch=async()=>new Response(JSON.stringify({template:{...base,scope:'PERSONAL',scoringPlan:{...plan,templateVersionId:randomUUID()}}}))
 await assert.rejects(getTemplateVersion(actor,versionId),ProtocolError)
})
test('synthetic preview exact saved revision and actor, preserves numeric zero/null and rejects text',async()=>{
 globalThis.fetch=async(url,init)=>{
  assert.match(String(url),/\/draft\/scoring-preview$/)
  assert.equal(new Headers(init?.headers).get('X-Expected-Psychologist-Id'),actor.id)
  assert.deepEqual(JSON.parse(String(init?.body)),{expectedRevision:2,expectedBaseVersionId:null,answers:[{questionId:q.id,type:'SINGLE_CHOICE',value:0}]})
  return new Response(JSON.stringify({kind:'SCORED',scales:[{scaleId:plan.scales[0].id,aggregation:'SUM',status:'COMPLETE',value:'0.00',missingQuestionIds:[]}]}))
 }
 const r=await previewScoring(actor,templateId,2,null,[{questionId:q.id,type:'SINGLE_CHOICE',value:0}])
 assert.equal(r.scales[0].value,'0.00')
})
test('publishing sends explicit scoring copy consent only when confirmed and role recheck detects cookie switch',async()=>{
 const admin:TemplateActor={role:'ADMIN',id:randomUUID()},calls:unknown[]=[]
 globalThis.fetch=async(url,init)=>{
  if(String(url).endsWith('/auth/me'))return new Response(JSON.stringify({admin:{id:randomUUID(),role:'ADMIN'}}))
  calls.push(JSON.parse(String(init?.body)))
  return new Response(JSON.stringify({template:{templateId,scope:'GLOBAL',versionId,versionNumber:1,sourceVersionId:null,copyAllowed:true,kind:'SCORED',title:content.title,author:'',instructions:'',questions:[q],publishedAt:'2026-12-30T10:00:00Z',scoringPlan:{...plan,templateVersionId:versionId}}}))
 }
 await publishDraft(admin,templateId,2,null)
 await publishDraft(admin,templateId,2,null,true)
 assert.deepEqual(calls,[{expectedRevision:2,expectedBaseVersionId:null},{expectedRevision:2,expectedBaseVersionId:null,confirmScoringCopyAllowed:true}])
 assert.equal(await verifyTemplateActor(admin),false)
})