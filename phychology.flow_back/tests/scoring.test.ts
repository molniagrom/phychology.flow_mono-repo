import assert from 'node:assert/strict'
import {test} from 'node:test'
import {evaluateScoringPlan,ScoringError,type ScoringPlan} from '../src/modules/therapy-domain/scoring.js'

const uid=(n:number)=>'00000000-0000-4000-8000-'+n.toString(16).padStart(12,'0')
const version=uid(1),numberId=uid(2),choiceId=uid(3),textId=uid(4),scaleOne=uid(5),scaleTwo=uid(6)
const questions=[
  {id:numberId,type:'NUMBER',prompt:'Synthetic quantity',required:false,min:-2,max:8},
  {id:choiceId,type:'SINGLE_CHOICE',prompt:'Synthetic choice',required:false,options:['A','B','C']},
  {id:textId,type:'TEXT',prompt:'Synthetic comment',required:false},
]
const n=(value:number)=>({questionId:numberId,type:'NUMBER',value})
const c=(value:number)=>({questionId:choiceId,type:'SINGLE_CHOICE',value})
const t=(value:string)=>({questionId:textId,type:'TEXT',value})
const num={questionId:numberId,kind:'NUMBER',reverse:false,coefficientMilli:1000} as const
const choice={questionId:choiceId,kind:'SINGLE_CHOICE',reverse:false,coefficientMilli:2000,pointsMilli:[-1000,0,3000]} as const
const numericTerm={...num}
const choiceTerm={...choice,pointsMilli:[...choice.pointsMilli]}
const plan:ScoringPlan={schemaVersion:1,templateVersionId:version,scales:[
  {id:scaleOne,aggregation:'SUM',terms:[numericTerm,choiceTerm]},
  {id:scaleTwo,aggregation:'PERCENT',terms:[{...numericTerm,reverse:true}]},
]}
const input=(answers:unknown[]=[],override:Record<string,unknown>={})=>({templateVersionId:version,questions,answers,plan,...override})
const failure=(fn:()=>unknown,code?:string)=>assert.throws(fn,(error:unknown)=>error instanceof ScoringError&&(!code||error.code===code))
const complete=(scaleId:string,aggregation:'SUM'|'PERCENT',value:string)=>({scaleId,aggregation,status:'COMPLETE',value,missingQuestionIds:[]})
const incomplete=(scaleId:string,aggregation:'SUM'|'PERCENT',missingQuestionIds:string[])=>({scaleId,aggregation,status:'INCOMPLETE',value:null,missingQuestionIds})

test('unscored is distinct from zero and has no result even with valid answers',()=>{
  assert.deepEqual(evaluateScoringPlan(input([n(0),c(1),t('sample')],{plan:null})),{kind:'UNSCORED',scales:[]})
  assert.deepEqual(evaluateScoringPlan(input([n(0),c(1)],{})),{kind:'SCORED',scales:[
    complete(scaleOne,'SUM','0.00'),complete(scaleTwo,'PERCENT','80.00'),
  ]})
})
test('weighted sum, reverse, independent scales, no text effect and order independent answers',()=>{
  const expected={kind:'SCORED',scales:[complete(scaleOne,'SUM','7.50'),complete(scaleTwo,'PERCENT','65.00')]}
  assert.deepEqual(evaluateScoringPlan(input([n(1.5),c(2),t('one')])),expected)
  assert.deepEqual(evaluateScoringPlan(input([t('different'),c(2),n(1.5)])),expected)
})
test('valid missing values are incomplete only on scales that reference them',()=>{
  assert.deepEqual(evaluateScoringPlan(input([n(0),t('ignored')])),{kind:'SCORED',scales:[
    incomplete(scaleOne,'SUM',[choiceId]),complete(scaleTwo,'PERCENT','80.00'),
  ]})
  assert.deepEqual(evaluateScoringPlan(input([])),{kind:'SCORED',scales:[
    incomplete(scaleOne,'SUM',[numberId,choiceId]),incomplete(scaleTwo,'PERCENT',[numberId]),
  ]})
})
test('percent is normalized to theoretical min/max including negative raw bounds',()=>{
  const percent:ScoringPlan={...plan,scales:[{...plan.scales[0],aggregation:'PERCENT'}]}
  assert.deepEqual(evaluateScoringPlan(input([n(-2),c(0)],{plan:percent})),{kind:'SCORED',scales:[complete(scaleOne,'PERCENT','0.00')]})
  assert.deepEqual(evaluateScoringPlan(input([n(8),c(2)],{plan:percent})),{kind:'SCORED',scales:[complete(scaleOne,'PERCENT','100.00')]})
  assert.deepEqual(evaluateScoringPlan(input([n(3),c(1)],{plan:percent})),{kind:'SCORED',scales:[complete(scaleOne,'PERCENT','38.89')]})
})
test('choice reverse is explicit min+max minus configured raw points, not option index',()=>{
  const reverse:ScoringPlan={...plan,scales:[{id:scaleOne,aggregation:'SUM',terms:[{...choiceTerm,reverse:true}]}]}
  assert.deepEqual(evaluateScoringPlan(input([c(0)],{plan:reverse})),{kind:'SCORED',scales:[complete(scaleOne,'SUM','6.00')]})
  assert.deepEqual(evaluateScoringPlan(input([c(1)],{plan:reverse})),{kind:'SCORED',scales:[complete(scaleOne,'SUM','4.00')]})
  assert.deepEqual(evaluateScoringPlan(input([c(2)],{plan:reverse})),{kind:'SCORED',scales:[complete(scaleOne,'SUM','-2.00')]})
})
test('decimal exactness, midpoint rounding away from zero, exponent and negative zero',()=>{
  const pure:ScoringPlan={...plan,scales:[{id:scaleOne,aggregation:'SUM',terms:[numericTerm]}]}
  for(const [value,expected] of [[1.005,'1.01'],[-1.005,'-1.01'],[1.0049999999999997,'1.00'],[-0.0049,'0.00'],[5e-324,'0.00'],[-5e-324,'0.00'],[-0,'0.00']] as const)
    assert.deepEqual(evaluateScoringPlan(input([n(value)],{plan:pure})),{kind:'SCORED',scales:[complete(scaleOne,'SUM',expected)]})
  const exact:ScoringPlan={...pure,scales:[{...pure.scales[0],terms:[{...numericTerm,coefficientMilli:1500}]}]}
  assert.deepEqual(evaluateScoringPlan(input([n(0.67)],{plan:exact})),{kind:'SCORED',scales:[complete(scaleOne,'SUM','1.01')]})
})
test('version pinning, strict shapes and canonical UUIDs',()=>{
  failure(()=>evaluateScoringPlan(input([],{templateVersionId:uid(99)})),'VERSION_MISMATCH')
  failure(()=>evaluateScoringPlan(input([],{plan:{...plan,schemaVersion:2}})),'INVALID_INPUT')
  failure(()=>evaluateScoringPlan(input([],{plan:{...plan,scaleFormula:'eval()'}})),'INVALID_INPUT')
  failure(()=>evaluateScoringPlan(input([],{templateId:uid(99)})),'INVALID_INPUT')
  const canonical=input([n(0),c(1)])
  assert.deepEqual(evaluateScoringPlan(canonical),evaluateScoringPlan(structuredClone(canonical)))
  const uppercase='00000000-0000-4000-8000-0000000000AA'
  const lower=uppercase.toLowerCase()
  const p={...plan,templateVersionId:uppercase}
  assert.deepEqual(evaluateScoringPlan(input([n(0),c(1)],{templateVersionId:lower,plan:p})),evaluateScoringPlan(canonical))
})
test('invalid answer IDs, duplicate IDs, type, bounds and option index are denied',()=>{
  for(const answers of [[{...n(0),questionId:uid(99)}],[n(0),n(1)],[{...n(0),type:'TEXT',value:'wrong'}],[n(9)],[n(-3)],[c(3)],[c(-1)],[c(0.5)],[n(Infinity)],[n(NaN)],[n(null as unknown as number)],[{...n(0),score:0}]])
    failure(()=>evaluateScoringPlan(input(answers)))
  failure(()=>evaluateScoringPlan(input([n(9)],{plan:null})),'INVALID_ANSWERS')
})
test('invalid plans reject wrong/unknown/TEXT refs, missing mappings, duplicate scales/terms and coefficients',()=>{
  for(const rule of [
    {...numericTerm,questionId:uid(99)},{...numericTerm,questionId:textId},{...numericTerm,questionId:choiceId},
    {...choiceTerm,pointsMilli:[0,1]}, {...choiceTerm,pointsMilli:[0,1,1_000_001]},
    {...numericTerm,coefficientMilli:0},{...numericTerm,coefficientMilli:100001},{...numericTerm,coefficientMilli:1.5},
    {...numericTerm,reverse:'true'},{...numericTerm,formula:'1+1'},
  ])failure(()=>evaluateScoringPlan(input([],{plan:{...plan,scales:[{...plan.scales[0],terms:[rule]}]}})))
  failure(()=>evaluateScoringPlan(input([],{plan:{...plan,scales:[plan.scales[0],plan.scales[0]]}})))
  failure(()=>evaluateScoringPlan(input([],{plan:{...plan,scales:[{...plan.scales[0],terms:[numericTerm,numericTerm]}]}})))
  failure(()=>evaluateScoringPlan(input([],{plan:{...plan,scales:[]}})))
})
test('pinned questions must be legitimate published shapes and scoring requires declared numeric bounds',()=>{
  failure(()=>evaluateScoringPlan(input([],{questions:[...questions,questions[0]]})),'INVALID_INPUT')
  failure(()=>evaluateScoringPlan(input([],{questions:questions.map(q=>q.id===choiceId?{...q,options:['A',' A ']}:q)})),'INVALID_INPUT')
  failure(()=>evaluateScoringPlan(input([],{questions:questions.map(q=>q.id===numberId?{...q,min:null}:q)})),'INVALID_PLAN')
  failure(()=>evaluateScoringPlan(input([],{questions:questions.map(q=>q.id===numberId?{...q,min:9}:q)})),'INVALID_INPUT')
})
test('zero-span percent is rejected even if included answers are missing; constant sum allowed',()=>{
  const constant:ScoringPlan={...plan,scales:[{id:scaleOne,aggregation:'PERCENT',terms:[{...choiceTerm,pointsMilli:[1000,1000,1000]}]}]}
  failure(()=>evaluateScoringPlan(input([],{plan:constant})),'INVALID_PLAN')
  failure(()=>evaluateScoringPlan(input([c(0)],{plan:constant})),'INVALID_PLAN')
  assert.deepEqual(evaluateScoringPlan(input([c(0)],{plan:{...constant,scales:[{...constant.scales[0],aggregation:'SUM'}]}})),{kind:'SCORED',scales:[complete(scaleOne,'SUM','2.00')]})
})
test('maximum bounded terms stay exact, output deterministic and inputs unchanged',()=>{
  const all=Array.from({length:60},(_,i)=>({id:uid(100+i),type:'NUMBER',prompt:'synthetic',required:false,min:-1_000_000,max:1_000_000}))
  const rules={schemaVersion:1,templateVersionId:version,scales:[{id:scaleOne,aggregation:'SUM',terms:all.map(q=>({questionId:q.id,kind:'NUMBER',coefficientMilli:100000,reverse:false}))}]}
  const data={templateVersionId:version,questions:all,plan:rules,answers:all.map(q=>({questionId:q.id,type:'NUMBER',value:1_000_000}))}
  const copy=structuredClone(data)
  assert.deepEqual(evaluateScoringPlan(data),{kind:'SCORED',scales:[complete(scaleOne,'SUM','6000000000.00')]})
  assert.deepEqual(data,copy)
  assert.deepEqual(evaluateScoringPlan(data),evaluateScoringPlan(copy))
})
test('aggregate cap and malformed unknown input fail without exposing raw values',()=>{
  failure(()=>evaluateScoringPlan(input([],{questions:Array.from({length:60},(_,i)=>({id:uid(100+i),type:'TEXT',required:false,prompt:'\u{1f642}'.repeat(2000)}))})),'PAYLOAD_TOO_LARGE')
  failure(()=>evaluateScoringPlan(null),'INVALID_INPUT')
  const cyclic:Record<string,unknown>={};cyclic.self=cyclic
  failure(()=>evaluateScoringPlan(cyclic),'INVALID_INPUT')
})