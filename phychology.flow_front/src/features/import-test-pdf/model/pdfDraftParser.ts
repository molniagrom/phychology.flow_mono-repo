import {draftContentSchema,publishable,type DraftContent,type TemplateQuestion} from '../../../entities/test-template/index.ts'

export type PdfSourcePage={page:number;text:string}
export type SourceFragment={page:number;text:string}
export type ImportWarningCode='NO_NUMBERED_QUESTIONS'|'SUGGESTED_TITLE'|'AMBIGUOUS_NUMBERING'|'UNASSIGNED_TEXT'|'QUESTION_LIMIT'|'SOURCE_CONTROL'|'EMPTY_PAGE'|'LONG_FIELD'
export type ImportWarning={code:ImportWarningCode;page?:number}
export type ProposedQuestion={
 id:string;prompt:string;options:string[];type:'UNKNOWN'|'TEXT'|'SINGLE_CHOICE'|'NUMBER';required:boolean|null;
 min:string;max:string;sourcePages:number[];
}
export type PdfDraftProposal={
 title:string;author:string;instructions:string;questions:ProposedQuestion[];
 fragments:SourceFragment[];warnings:ImportWarning[];sourceRange:{start:number;end:number};
}
export type ProposalError='TITLE'|'QUESTION_COUNT'|'QUESTION_FIELDS'|'OPTION_FIELDS'|'NUMBER_BOUNDS'|'CONTENT_LIMIT'
export type ReviewedContent={ok:true;content:DraftContent}|{ok:false;errors:ProposalError[]}
const explicitQuestion=/^(?:Question|Вопрос)\s+(\d{1,3})\s*[:.)-]\s*(.*)$/iu
const numberedQuestion=/^(\d{1,3})[.)]\s+(.+)$/u
const letterOption=/^[A-Ha-hА-За-з][.)]\s+(.+)$/u
const bulletOption=/^[•●▪◦]\s+(.+)$/u
const forbidden=(value:string)=>[...value].some(c=>{const n=c.codePointAt(0)!;return /\p{Cf}/u.test(c)||n<=8||n>=11&&n<=31||n>=127&&n<=159})
const integer=/^-?(?:0|[1-9]\d*)$/
const limit=60
const uniquePages=(pages:number[],page:number)=>pages.includes(page)?pages:[...pages,page]

export function blankQuestion(id:string=crypto.randomUUID()):ProposedQuestion{
 return {id,prompt:'',options:[],type:'UNKNOWN',required:null,min:'',max:'',sourcePages:[]}
}

/**
 * Conservative text proposal: never infers answer type, required, keys or scores.
 * Original text stays in a separate source preview. Unassigned/ambiguous lines are retained.
 */
export function proposePdfDraft(pages:readonly PdfSourcePage[],start:number,end:number,makeId:()=>string=()=>crypto.randomUUID()):PdfDraftProposal{
 if(!Number.isInteger(start)||!Number.isInteger(end)||start<1||start>end||end-start>=20)throw new Error('INVALID_PAGE_RANGE')
 const selected=pages.filter(p=>p.page>=start&&p.page<=end)
 if(selected.length!==end-start+1||selected.some((p,i)=>p.page!==start+i))throw new Error('INVALID_PAGE_RANGE')
 const questions:ProposedQuestion[]=[],fragments:SourceFragment[]=[],warnings:ImportWarning[]=[]
 const warn=(code:ImportWarningCode,page?:number)=>{if(!warnings.some(w=>w.code===code&&w.page===page))warnings.push({code,...(page===undefined?{}:{page})})}
 let title='',author='',instructions='',current:ProposedQuestion|null=null,lastNumber=0,seenQuestion=false,blockedSection=false
 const prefix:SourceFragment[]=[]
 for(const source of selected){
  if(!source.text.trim())warn('EMPTY_PAGE',source.page)
  if(forbidden(source.text))warn('SOURCE_CONTROL',source.page)
  for(const raw of source.text.split(/\r?\n/u)){
   const line=raw.trim()
   if(!line)continue
   const matched=explicitQuestion.exec(line)??numberedQuestion.exec(line)
   if(matched){
    seenQuestion=true
    const n=Number(matched[1])
    // A reset can indicate another test or numbered answer choices. Keep the ambiguous section for manual review.
    if(n<=lastNumber||n<1){blockedSection=true;current=null;fragments.push({page:source.page,text:line});warn('AMBIGUOUS_NUMBERING',source.page);continue}
    lastNumber=n
    if(blockedSection||questions.length>=limit){current=null;fragments.push({page:source.page,text:line});warn(blockedSection?'AMBIGUOUS_NUMBERING':'QUESTION_LIMIT',source.page);continue}
    current={...blankQuestion(makeId()),prompt:matched[2],sourcePages:[source.page]}
    questions.push(current)
    if(current.prompt.length>500)warn('LONG_FIELD',source.page)
    continue
   }
   if(!seenQuestion){prefix.push({page:source.page,text:line});continue}
   if(!current||blockedSection){fragments.push({page:source.page,text:line});warn('UNASSIGNED_TEXT',source.page);continue}
   const option=letterOption.exec(line)??bulletOption.exec(line)
   if(option){
    if(current.options.length>=20){fragments.push({page:source.page,text:line});warn('LONG_FIELD',source.page);continue}
    current.options.push(option[1]);current.sourcePages=uniquePages(current.sourcePages,source.page)
    if(option[1].length>200)warn('LONG_FIELD',source.page)
    continue
   }
   // Do not silently attach a footer or continuation to a question/option.
   fragments.push({page:source.page,text:line});warn('UNASSIGNED_TEXT',source.page)
  }
 }
 for(const item of prefix){
  const explicitTitle=/^(?:Название|Title)\s*:\s*(.+)$/iu.exec(item.text)
  const explicitAuthor=/^(?:Автор|Author)\s*:\s*(.+)$/iu.exec(item.text)
  if(!title&&explicitTitle){title=explicitTitle[1];if(title.length>200)warn('LONG_FIELD',item.page);continue}
  if(!author&&explicitAuthor){author=explicitAuthor[1];if(author.length>200)warn('LONG_FIELD',item.page);continue}
  if(!title&&!instructions&&!explicitAuthor&&!/^(?:Инструкция|Instructions?)\s*:/iu.test(item.text)&&item.text.length<=200){
   title=item.text;warn('SUGGESTED_TITLE',item.page);continue
  }
  const line=item.text.replace(/^(?:Инструкция|Instructions?)\s*:\s*/iu,'')
  const next=instructions?instructions+'\n'+line:line
  if(next.length<=2000)instructions=next
  else{fragments.push(item);warn('LONG_FIELD',item.page)}
 }
 if(!questions.length)warn('NO_NUMBERED_QUESTIONS')
 return {title,author,instructions,questions,fragments,warnings,sourceRange:{start,end}}
}
function bound(value:string){
 if(value==='')return null
 if(!integer.test(value))return undefined
 const n=Number(value)
 return Number.isInteger(n)&&n>=-1_000_000&&n<=1_000_000?n:undefined
}

/** Transfer only explicit author decisions. Never infer type/required or silently discard recognized options. */
export function reviewedDraftContent(proposal:PdfDraftProposal):ReviewedContent{
 const errors:ProposalError[]=[]
 const add=(error:ProposalError)=>{if(!errors.includes(error))errors.push(error)}
 if(!proposal.title.trim()||proposal.title.length>200||proposal.author.length>200||proposal.instructions.length>2000)add('TITLE')
 if(proposal.questions.length<1||proposal.questions.length>60)add('QUESTION_COUNT')
 const questions:TemplateQuestion[]=[]
 for(const q of proposal.questions){
  if(!q.prompt.trim()||q.prompt.length>500||q.required===null||q.type==='UNKNOWN'){add('QUESTION_FIELDS');continue}
  const base={id:q.id,prompt:q.prompt,required:q.required}
  if(q.type==='SINGLE_CHOICE'){
   if(q.options.length<2||q.options.length>20||q.options.some(s=>!s.trim()||s.length>200)||new Set(q.options.map(s=>s.trim())).size!==q.options.length){add('OPTION_FIELDS');continue}
   questions.push({...base,type:'SINGLE_CHOICE',options:[...q.options]})
  }else{
   if(q.options.length){add('OPTION_FIELDS');continue}
   if(q.type==='TEXT')questions.push({...base,type:'TEXT'})
   else{
    const min=bound(q.min),max=bound(q.max)
    if(min===undefined||max===undefined||min!==null&&max!==null&&min>max){add('NUMBER_BOUNDS');continue}
    questions.push({...base,type:'NUMBER',min,max})
   }
  }
 }
 if(errors.length)return {ok:false,errors}
 const result=draftContentSchema.safeParse({title:proposal.title,author:proposal.author,instructions:proposal.instructions,questions})
 if(!result.success||!publishable(result.data))return {ok:false,errors:['CONTENT_LIMIT']}
 return {ok:true,content:result.data}
}
