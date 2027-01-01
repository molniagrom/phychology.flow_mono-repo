import assert from 'node:assert/strict'
import {test} from 'node:test'
import {deleteSavedDraft,type DraftDeletionPorts} from '../src/modules/test-templates/draft-deletion.service.js'
const id='00000000-0000-4000-8000-000000000001',base='00000000-0000-4000-8000-000000000002'
const input={expectedRevision:8,expectedBaseVersionId:base}
test('delete use case locks, reads metadata and removes exact revision only',async()=>{
  const order:string[]=[]
  const ports:DraftDeletionPorts={
    lock:async()=>{order.push('lock');return id},
    read:async value=>{assert.equal(value,id);order.push('read');return {revision:8,baseVersionId:base}},
    remove:async(value,expected)=>{assert.equal(value,id);assert.deepEqual(expected,input);order.push('remove');return {templateId:id,deletedRevision:8,baseVersionId:base}}
  }
  assert.deepEqual(await deleteSavedDraft(ports,input),{templateId:id,deletedRevision:8,baseVersionId:base,deleted:true})
  assert.deepEqual(order,['lock','read','remove'])
})
test('absent or stale same-base draft never calls remove, missing row during exact delete conflicts',async()=>{
  let removals=0
  const ports:DraftDeletionPorts={lock:async()=>id,read:async()=>null,remove:async()=>{removals++;return undefined}}
  await assert.rejects(deleteSavedDraft(ports,input),{code:'NOT_FOUND'})
  await assert.rejects(deleteSavedDraft({...ports,read:async()=>({revision:9,baseVersionId:base})},input),{code:'DRAFT_CONFLICT'})
  assert.equal(removals,0)
  await assert.rejects(deleteSavedDraft({...ports,read:async()=>({revision:8,baseVersionId:base})},input),{code:'DRAFT_CONFLICT'})
  assert.equal(removals,1)
})
