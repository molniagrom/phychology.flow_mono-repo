import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {afterEach,test} from 'node:test'
import {ApiError,ProtocolError} from '../src/shared/api/http.ts'
import {getClientAttempt,startClientAttempt,saveClientAttempt,submitClientAttempt,getPsychSubmittedAttempt,saveAttemptSchema,validPinnedAnswers,sameAnswers,type AttemptAnswer} from '../src/entities/client-attempt/index.ts'
import {fieldsFromAnswers,snapshotFromFields} from '../src/features/client-attempt/model/answerDraft.ts'
import type {AssignmentQuestion} from '../src/entities/assignment/index.ts'

const actor=randomUUID(),psych=randomUUID(),card=randomUUID(),member=randomUUID(),assignment=randomUUID(),id=randomUUID(),textId=randomUUID(),choiceId=randomUUID(),numberId=randomUUID()
const created='2026-12-30T10:00:00.000Z'
const questions:AssignmentQuestion[]=[{id:textId,type:'TEXT',prompt:'Synthetic text',required:true},{id:choiceId,type:'SINGLE_CHOICE',prompt:'Synthetic choice',required:false,options:['A','B']},{id:numberId,type:'NUMBER',prompt:'Synthetic number',required:true,min:0,max:10}]
const answers:AttemptAnswer[]=[{questionId:textId,type:'TEXT',value:'Synthetic response'},{questionId:choiceId,type:'SINGLE_CHOICE',value:0},{questionId:numberId,type:'NUMBER',value:0}]
const draft={id,assignmentId:assignment,status:'DRAFT',revision:1,position:0,startedAt:created,updatedAt:created,submittedAt:null,answers:[]}
const saved={...draft,revision:2,position:2,answers}
const submitted={...saved,status:'SUBMITTED',revision:3,submittedAt:created,answers:[]}
const original=globalThis.fetch
afterEach(()=>{globalThis.fetch=original})
const response=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status})
test('draft conversion preserves answer 0, trims TEXT, distinguishes skipped required and rejects invalid bounds/index',()=>{
 const converted=snapshotFromFields(questions,{[textId]:'  Synthetic response\n',[choiceId]:'0',[numberId]:'0'})
 assert.deepEqual(converted.answers,answers);assert.deepEqual(converted.invalid,[]);assert.deepEqual(converted.missingRequired,[])
 assert.deepEqual(fieldsFromAnswers(converted.answers),{[textId]:'Synthetic response',[choiceId]:'0',[numberId]:'0'})
 assert.deepEqual(snapshotFromFields(questions,{[textId]:' ',[numberId]:''}).missingRequired,[textId,numberId])
 assert.deepEqual(snapshotFromFields(questions,{[textId]:'x\u0000y',[choiceId]:'2',[numberId]:'11'}).invalid,[textId,choiceId,numberId])
 assert.equal(snapshotFromFields(questions,{[numberId]:'0.5'}).answers[0].value,0.5)
 assert.equal(validPinnedAnswers(answers,questions),true);assert.equal(validPinnedAnswers([...answers].reverse(),questions),false)
 assert.equal(validPinnedAnswers([{questionId:choiceId,type:'SINGLE_CHOICE',value:2}],questions),false)
 assert.equal(sameAnswers(answers,[...answers]),true)
})
test('PATCH aggregate body limit rejects Unicode oversized snapshot and duplicate/unknown properties',()=>{
 const large=Array.from({length:60},()=>({questionId:randomUUID(),type:'TEXT' as const,value:'界'.repeat(2000)}))
 assert.equal(saveAttemptSchema.safeParse({expectedRevision:1,position:0,answers:large}).success,false)
 assert.equal(saveAttemptSchema.safeParse({expectedRevision:1,position:60,answers:[]}).success,false)
 assert.equal(saveAttemptSchema.safeParse({expectedRevision:1,position:0,answers:[answers[0],answers[0]]}).success,false)
 assert.equal(saveAttemptSchema.safeParse({expectedRevision:1,position:0,answers,score:0}).success,false)
})
test('exact own attempt GET/POST/PATCH/submit uses role header and UTC position, safe transport and no automatic retry',async()=>{
 const path='/api/v1/client/memberships/'+member+'/assignments/'+assignment+'/attempt',calls:Array<{url:string;init:RequestInit|undefined}>=[]
 const signal=new AbortController().signal
 globalThis.fetch=async(url,init)=>{
  const requestUrl=String(url),h=new Headers(init?.headers);calls.push({url:requestUrl,init})
  assert.equal(h.get('X-Expected-Client-Id'),actor);assert.equal(h.has('X-Expected-Psychologist-Id'),false)
  assert.equal(init?.credentials,'include');assert.equal(init?.referrerPolicy,'no-referrer');assert.equal(init?.redirect,'error');assert.equal(init?.cache,'no-store');assert.equal(init?.signal,signal)
  if(init?.method==='GET')return response({attempt:null})
  if(init?.method==='PATCH')return response({attempt:saved})
  if(requestUrl.endsWith('/submit'))return response({attempt:submitted})
  return response({attempt:draft},201)
 }
 assert.equal(await getClientAttempt(actor,member,assignment,signal),null)
 await startClientAttempt(actor,member,assignment,signal);await saveClientAttempt(actor,member,assignment,{expectedRevision:1,position:2,answers},signal);await submitClientAttempt(actor,member,assignment,2,signal)
 assert.deepEqual(calls.map(c=>[c.url,c.init?.method]),[[path,'GET'],[path,'POST'],[path,'PATCH'],[path+'/submit','POST']])
 assert.deepEqual(JSON.parse(String(calls[1].init?.body)),{});assert.deepEqual(JSON.parse(String(calls[2].init?.body)),{expectedRevision:1,position:2,answers});assert.deepEqual(JSON.parse(String(calls[3].init?.body)),{expectedRevision:2})
})
test('client strict submitted DTO never carries answers, draft/response assignment and CAS mismatches fail closed',async()=>{
 globalThis.fetch=async()=>response({attempt:{...submitted,answers}})
 await assert.rejects(getClientAttempt(actor,member,assignment),ProtocolError)
 globalThis.fetch=async()=>response({attempt:{...draft,assignmentId:randomUUID()}})
 await assert.rejects(getClientAttempt(actor,member,assignment),ProtocolError)
 globalThis.fetch=async()=>response({attempt:{...saved,position:1}})
 await assert.rejects(saveClientAttempt(actor,member,assignment,{expectedRevision:1,position:2,answers}),ProtocolError)
 globalThis.fetch=async()=>response({attempt:{...draft,revision:1,position:0,answers:[]}})
 await assert.rejects(submitClientAttempt(actor,member,assignment,1),ProtocolError)
})
test('same save replay and no-op return correct revision; 409/429 do not auto-retry and required fields are sanitized',async()=>{
 const input={expectedRevision:1,position:2,answers}
 let n=0
 globalThis.fetch=async()=>{n++;return response({error:{code:'ATTEMPT_CONFLICT'}},409)}
 await assert.rejects(saveClientAttempt(actor,member,assignment,input),e=>e instanceof ApiError&&e.code==='ATTEMPT_CONFLICT');assert.equal(n,1)
 globalThis.fetch=async(_url,init)=>{n++;assert.deepEqual(JSON.parse(String(init?.body)),input);return response({attempt:saved})}
 assert.equal((await saveClientAttempt(actor,member,assignment,input)).revision,2);assert.equal(n,2)
 globalThis.fetch=async()=>response({attempt:{...saved,revision:1}})
 assert.equal((await saveClientAttempt(actor,member,assignment,input)).revision,1)
 globalThis.fetch=async()=>response({error:{code:'ATTEMPT_INCOMPLETE',fields:{[textId]:'REQUIRED'}}},422)
 await assert.rejects(submitClientAttempt(actor,member,assignment,2),e=>e instanceof ApiError&&e.code==='ATTEMPT_INCOMPLETE'&&e.fields[textId]==='REQUIRED')
 globalThis.fetch=async()=>response({error:{code:'ATTEMPT_INCOMPLETE',fields:{[textId]:'raw private answer'}}},422)
 await assert.rejects(submitClientAttempt(actor,member,assignment,2),e=>e instanceof ApiError&&Object.keys(e.fields).length===0)
})
test('psychologist strict submitted-only DTO rejects draft or clinical keys and maps choice/number values from pinned questions',async()=>{
 const receipt={id:submitted.id,assignmentId:submitted.assignmentId,status:submitted.status,revision:submitted.revision,startedAt:submitted.startedAt,updatedAt:submitted.updatedAt,submittedAt:submitted.submittedAt}
 const psychAttempt={...receipt,answers,content:{title:'Synthetic form',instructions:'',questions}}
 globalThis.fetch=async(url,init)=>{assert.equal(String(url),'/api/v1/psychologist/client-cards/'+card+'/assignments/'+assignment+'/attempt');assert.equal(new Headers(init?.headers).get('X-Expected-Psychologist-Id'),psych);return response({attempt:psychAttempt})}
 const result=await getPsychSubmittedAttempt(psych,card,assignment);assert.equal(result?.answers[2].value,0)
 globalThis.fetch=async()=>response({attempt:{...psychAttempt,status:'DRAFT'}})
 await assert.rejects(getPsychSubmittedAttempt(psych,card,assignment),ProtocolError)
 globalThis.fetch=async()=>response({attempt:{...psychAttempt,score:0}})
 await assert.rejects(getPsychSubmittedAttempt(psych,card,assignment),ProtocolError)
 globalThis.fetch=async()=>response({attempt:null})
 assert.equal(await getPsychSubmittedAttempt(psych,card,assignment),null)
})
