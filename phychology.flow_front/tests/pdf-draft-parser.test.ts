import assert from 'node:assert/strict'
import {test} from 'node:test'
import {blankQuestion,proposePdfDraft,reviewedDraftContent} from '../src/features/import-test-pdf/model/pdfDraftParser.ts'
const id=()=>crypto.randomUUID()
test('imports numbered text and explicit options with page evidence, no assumed type/required/scoring',()=>{
 const proposal=proposePdfDraft([{page:1,text:'Title: Synthetic test\nInstructions: Answer carefully\n1. First synthetic question\nA. One\nB. Two'},{page:2,text:'2) Second synthetic question\nA footer that needs review'}],1,2,id)
 assert.equal(proposal.title,'Synthetic test')
 assert.equal(proposal.instructions,'Answer carefully')
 assert.equal(proposal.questions.length,2)
 assert.deepEqual(proposal.questions[0].options,['One','Two'])
 assert.deepEqual(proposal.questions[0].sourcePages,[1])
 assert.deepEqual(proposal.questions[1].sourcePages,[2])
 assert.equal(proposal.questions[0].type,'UNKNOWN')
 assert.equal(proposal.questions[0].required,null)
 assert.deepEqual(proposal.fragments,[{page:2,text:'A footer that needs review'}])
 assert.equal(reviewedDraftContent(proposal).ok,false)
 const reviewed={...proposal,questions:proposal.questions.map((q,i)=>({...q,type:i===0?'SINGLE_CHOICE' as const:'TEXT' as const,required:false}))}
 const converted=reviewedDraftContent(reviewed)
 assert.equal(converted.ok,true)
 if(converted.ok){assert.equal(converted.content.questions.length,2);assert.equal(converted.content.scoringPlan,undefined)}
})
test('ambiguous numbering reset, missing text and long fields retained rather than guessed or truncated',()=>{
 const proposal=proposePdfDraft([{page:1,text:'Synthetic\n1. Prompt\nA. Choice\n1) Numbering reset\n2. New section'},{page:2,text:''}],1,2,id)
 assert.equal(proposal.questions.length,1)
 assert(proposal.warnings.some(w=>w.code==='AMBIGUOUS_NUMBERING'))
 assert(proposal.warnings.some(w=>w.code==='EMPTY_PAGE'))
 assert(proposal.fragments.some(f=>f.text.includes('New section')))
 const long='x'.repeat(501),result=proposePdfDraft([{page:1,text:'Title: Test\n1. '+long}],1,1,id)
 assert.equal(result.questions[0].prompt.length,501)
 assert(result.warnings.some(w=>w.code==='LONG_FIELD'))
 assert.throws(()=>proposePdfDraft([{page:1,text:'x'}],1,2),/INVALID_PAGE_RANGE/)
})
test('exact selected pages, required choices and options cannot be silently discarded',()=>{
 const result=proposePdfDraft([{page:1,text:'Title: Other\n1. Other question'},{page:2,text:'Title: Chosen\n1. Chosen question\nA. One\nB. Two'}],2,2,id)
 assert.equal(result.title,'Chosen');assert.equal(result.questions[0].prompt,'Chosen question')
 const asText={...result,questions:[{...result.questions[0],type:'TEXT' as const,required:false}]}
 assert.deepEqual(reviewedDraftContent(asText),{ok:false,errors:['OPTION_FIELDS']})
 const cleared={...asText,questions:[{...asText.questions[0],options:[]}]}
 assert.equal(reviewedDraftContent(cleared).ok,true)
 const numeric={...result,questions:[{...blankQuestion(id()),prompt:'Numeric',type:'NUMBER' as const,required:false,min:'0',max:'-1'}]}
 assert.deepEqual(reviewedDraftContent(numeric),{ok:false,errors:['NUMBER_BOUNDS']})
})
