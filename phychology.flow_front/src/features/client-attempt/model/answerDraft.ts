import type {AssignmentQuestion} from '../../../entities/assignment/index.ts'
import {allowedText,type AttemptAnswer} from '../../../entities/client-attempt/index.ts'

export type AnswerFields=Record<string,string>
export function fieldsFromAnswers(answers:readonly AttemptAnswer[]):AnswerFields{
 return Object.fromEntries(answers.map(answer=>[answer.questionId,String(answer.value)]))
}
export function snapshotFromFields(questions:readonly AssignmentQuestion[],fields:AnswerFields){
 const answers:AttemptAnswer[]=[],invalid:string[]=[],missingRequired:string[]=[]
 for(const q of questions){
  const raw=fields[q.id]??''
  const trimmed=raw.trim()
  if(!trimmed){if(q.required)missingRequired.push(q.id);continue}
  if(q.type==='TEXT'){
   if(trimmed.length>2000||!allowedText(trimmed)){invalid.push(q.id);continue}
   answers.push({questionId:q.id,type:'TEXT',value:trimmed})
  }else if(q.type==='SINGLE_CHOICE'){
   const value=Number(raw)
   if(!/^\d+$/.test(raw)||!Number.isInteger(value)||value<0||value>=q.options.length){invalid.push(q.id);continue}
   answers.push({questionId:q.id,type:'SINGLE_CHOICE',value})
  }else{
   const value=Number(raw)
   if(!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(trimmed)||!Number.isFinite(value)||value< -1000000||value>1000000||q.min!==null&&value<q.min||q.max!==null&&value>q.max){invalid.push(q.id);continue}
   answers.push({questionId:q.id,type:'NUMBER',value})
  }
 }
 return {answers,invalid,missingRequired}
}
