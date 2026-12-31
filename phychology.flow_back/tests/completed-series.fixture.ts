import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import type {PoolClient} from 'pg'
import {protocolRepository} from '../src/modules/protocols/protocol.repository.js'
import {testTemplateRepository} from '../src/modules/test-templates/test-template.repository.js'
import {clientCardRepository} from '../src/modules/client-cards/client-card.repository.js'
import {clientIdentityRepository} from '../src/modules/client-identity/client-identity.repository.js'
import {assignmentService} from '../src/modules/test-assignments/assignment.service.js'
import {attemptService} from '../src/modules/test-attempts/attempt.service.js'
import {newSessionToken,hashSessionToken} from '../src/modules/auth/session.js'
import type {AssignmentInput} from '../src/modules/test-assignments/assignment.schemas.js'
export async function completedSeries(a:PoolClient,mode:'calendar'|'afterCompletion',total:number){
  const owner={role:'PSYCHOLOGIST' as const,id:randomUUID()},ownerToken=newSessionToken()
  await a.query("INSERT INTO users(id,email_normalized,display_name,password_hash) VALUES($1,$2,'Synthetic owner','Synthetic')",[owner.id,'continuation-'+owner.id+'@example.test'])
  await a.query("INSERT INTO auth_sessions(id,user_id,token_hash,expires_at) VALUES($1,$2,$3,now()+interval '1 hour')",[randomUUID(),owner.id,hashSessionToken(ownerToken)])
  const protocol=await protocolRepository(a).createPublishedProtocol(owner,{title:'Synthetic stages',stageTitles:['Initial','Next']})
  const initial=await clientCardRepository(a).create(owner.id,{protocolVersionId:protocol.versionId,stageId:protocol.stages[0]!.id,clientRequestId:randomUUID()})
  const invite=new URL(initial.credentials.link).hash.slice(1),identity=clientIdentityRepository(a),setup=await identity.prepare(invite,initial.credentials.code);assert.ok(!('failure' in setup))
  const accepted=await identity.acceptNew(invite,{code:initial.credentials.code,setupToken:setup.setupToken,pseudonym:'Synthetic alias',password:'Synthetic passphrase for test'});assert.ok(!('failure' in accepted))
  const card=initial.card.id,membership=accepted.data.memberships[0]!.id,clientId=accepted.data.client.id,token=accepted.token
  const repo=testTemplateRepository(a),draft=await repo.createBlankDraft(owner)
  const question={id:randomUUID(),type:'NUMBER' as const,prompt:'Quantity',required:true,min:0,max:10}
  const saved=await repo.saveDraft(owner,draft.templateId,{
    expectedRevision:draft.revision,expectedBaseVersionId:null,title:'Synthetic series',author:'',instructions:'',questions:[question],
    scoringPlan:{schemaVersion:1,scales:[{id:randomUUID(),aggregation:'SUM',terms:[
      {questionId:question.id,kind:'NUMBER',reverse:false,coefficientMilli:1000,min:0,max:10},
    ]}]},
  })
  const version=await repo.publishDraft(owner,saved.templateId,saved.revision,saved.baseVersionId)
  const today:string=(await a.query("SELECT to_char((clock_timestamp() AT TIME ZONE 'UTC')::date,'YYYY-MM-DD') date")).rows[0].date
  const common={total,firstDate:today,timeZone:'UTC',earlyOpeningDays:total,intervalDays:1}
  const input:AssignmentInput={clientRequestId:randomUUID(),
    source:{kind:'BUILT_IN',versionId:version.versionId,resultVisibility:'AFTER_REVIEW'},
    schedule:mode==='calendar'?{mode,...common,missedPolicy:'pause'}:{mode,...common}}
  const assignments=assignmentService(a),attempts=attemptService(a)
  const {assignment}=await assignments.create(owner.id,card,input)
  async function completeNext(){
    const state=await assignments.listClientOccurrences(token,clientId,membership,assignment.id)
    const id=state.nextOccurrenceId
    assert.ok(id)
    const args=[token,clientId,membership,assignment.id] as const
    await attempts.start(...args,id)
    await attempts.save(...args,{expectedRevision:1,position:0,answers:[{questionId:question.id,type:'NUMBER',value:0}]},id)
    await attempts.submit(...args,2,id)
  }
  for(let n=0;n<total;n++)await completeNext()
  return {owner,ownerToken,token,clientId,membership,card,assignment,input,protocol,today,completeNext}
}
