import assert from 'node:assert/strict'
import {test} from 'node:test'
import {historicalFields,historicalSnapshot} from '../src/modules/test-history/manual-history.domain.js'
import {historicalCreate} from '../src/modules/test-history/manual-history.schemas.js'
import type {Question} from '../src/modules/test-templates/test-template.schemas.js'
const id=(n:number)=>'00000000-0000-4000-8000-'+n.toString().padStart(12,'0')
const versionId=id(1),numberId=id(2),choiceId=id(3),sum=id(4),percent=id(5)
const questions:Question[]=[
  {id:numberId,type:'NUMBER',prompt:'Synthetic bounded quantity',required:false,min:-1,max:1},
  {id:choiceId,type:'SINGLE_CHOICE',prompt:'Synthetic choice',required:false,options:['A','B']},
]
const plan={schemaVersion:1,templateVersionId:versionId,scales:[
  {id:sum,aggregation:'SUM',terms:[{kind:'NUMBER',questionId:numberId,min:-1,max:1,reverse:true,coefficientMilli:5},
      {kind:'SINGLE_CHOICE',questionId:choiceId,optionSnapshot:['A','B'],pointsMilli:[-1,1],reverse:false,coefficientMilli:1000}]},
  {id:percent,aggregation:'PERCENT',terms:[{kind:'NUMBER',questionId:numberId,min:-1,max:1,reverse:false,coefficientMilli:1000}]},
]}
test('author bounds use exact weighted endpoints rounded to two decimals; percent is normalized',()=>{
  const fields=historicalFields(versionId,plan,questions)
  assert.deepEqual(fields,[{scaleId:sum,aggregation:'SUM',min:'-0.01',max:'0.01'},{scaleId:percent,aggregation:'PERCENT',min:'0.00',max:'100.00'}])
  assert.deepEqual(historicalSnapshot(fields,[{scaleId:percent,value:null},{scaleId:sum,value:'0.00'}]),
    {schemaVersion:1,scales:[{scaleId:sum,aggregation:'SUM',status:'COMPLETE',value:'0.00'},{scaleId:percent,aggregation:'PERCENT',status:'INCOMPLETE',value:null}]})
  assert.equal(historicalSnapshot(fields,[{scaleId:sum,value:'0.02'},{scaleId:percent,value:'50.00'}]),null)
  assert.equal(historicalSnapshot(fields,[{scaleId:sum,value:'0.00'},{scaleId:percent,value:'100.01'}]),null)
  assert.equal(historicalSnapshot(fields,[{scaleId:sum,value:'0.00'}]),null)
  assert.throws(()=>historicalFields(id(99),plan,questions))
  assert.throws(()=>historicalFields(versionId,plan,questions.map(q=>q.type==='NUMBER'?{...q,max:2}:q)))
})
test('manual input civil date, explicit IANA zone and exact decimal fields reject guessed/coerced values',()=>{
  const body={clientRequestId:id(10),testVersionId:versionId,protocolVersionId:id(11),stageId:id(12),
    date:'2020-02-29',timeZone:'Europe/Chisinau',visibility:'OWNER_ONLY',scales:[{scaleId:sum,value:'0.00'}]}
  assert.ok(historicalCreate.safeParse(body).success)
  for(const bad of [{date:'2021-02-29'},{timeZone:'UTC+2'},{timeZone:undefined},{scales:[{scaleId:sum,value:0}]},
    {scales:[{scaleId:sum,value:'-0.00'}]},{scales:[{scaleId:sum,value:'1e2'}]},{scales:[{scaleId:sum,value:'1.000'}]},
    {scales:[{scaleId:sum,value:'0.00'},{scaleId:sum,value:null}]},{authorId:id(42)}]){
    assert.equal(historicalCreate.safeParse({...body,...bad}).success,false)
  }
})