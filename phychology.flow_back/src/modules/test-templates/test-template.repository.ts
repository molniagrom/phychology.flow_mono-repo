import { randomUUID } from 'node:crypto'
import type { Pool, PoolClient } from 'pg'
import type { ProtocolActor } from '../protocols/protocol.repository.js'
import {
  templateIdSchema,pageSchema,draftSaveSchema,revisionSchema,publicationContent,externalLinkSchema,
  type PageInput,type SaveDraftInput,type Question,type DraftContent,type ExternalLinkInput,
} from './test-template.schemas.js'

export type TestTemplateActor=ProtocolActor
export type Scope='GLOBAL'|'PERSONAL'
type Common={templateId:string;scope:Scope;sourceVersionId:string|null;copyAllowed:boolean;kind:'UNSCORED';title:string;author:string}
export type PublishedTestTemplate=Common & {versionId:string;versionNumber:number;instructions:string;questions:Question[];publishedAt:string}
export type TestTemplateDraft=Common & {revision:number;baseVersionId:string|null;instructions:string;questions:Question[];updatedAt:string}
export type PublishedSummary=Omit<PublishedTestTemplate,'instructions'|'questions'> & {questionCount:number}
export type DraftSummary=Omit<TestTemplateDraft,'instructions'|'questions'> & {questionCount:number}
export type ExternalTestLink={id:string;title:string;url:string;sourceNote:string;createdAt:string}
export type Page<T>={items:T[];page:number;limit:number;total:number}
export type TemplateErrorCode='INVALID_INPUT'|'FORBIDDEN'|'NOT_FOUND'|'DRAFT_EXISTS'|'DRAFT_CONFLICT'|'VERSION_CONFLICT'
export class TemplateError extends Error {
  constructor(public readonly code:TemplateErrorCode){super(code)}
}

type TimedRow<T,K extends keyof T>=Omit<T,K>&Record<K,Date|string>
type PublishedRow=TimedRow<PublishedTestTemplate,'publishedAt'>
type DraftRow=TimedRow<TestTemplateDraft,'updatedAt'>
type ExternalRow=TimedRow<ExternalTestLink,'createdAt'>
const iso=(value:Date|string)=>new Date(value).toISOString()
const publishedDto=(row:PublishedRow):PublishedTestTemplate=>({...row,publishedAt:iso(row.publishedAt)})
const draftDto=(row:DraftRow):TestTemplateDraft=>({...row,updatedAt:iso(row.updatedAt)})
const externalDto=(row:ExternalRow):ExternalTestLink=>({...row,createdAt:iso(row.createdAt)})
const pubSummaryDto=(row:TimedRow<PublishedSummary,'publishedAt'>):PublishedSummary=>({...row,publishedAt:iso(row.publishedAt)})
const draftSummaryDto=(row:TimedRow<DraftSummary,'updatedAt'>):DraftSummary=>({...row,updatedAt:iso(row.updatedAt)})

const readable=`(t.scope='GLOBAL' OR ($1::text='PSYCHOLOGIST' AND t.scope='PERSONAL' AND t.owner_psychologist_id=$2::uuid))`
const editable=`(($1::text='ADMIN' AND t.scope='GLOBAL') OR ($1::text='PSYCHOLOGIST' AND t.scope='PERSONAL' AND t.owner_psychologist_id=$2::uuid))`
const common=`t.id AS "templateId",t.scope,t.source_version_id AS "sourceVersionId",t.copy_allowed AS "copyAllowed"`
const pubBase=`${common},v.id AS "versionId",v.version_number AS "versionNumber",v.kind,v.title,v.author,v.published_at AS "publishedAt"`
const draftBase=`${common},d.revision,d.base_version_id AS "baseVersionId",d.kind,d.title,d.author,d.updated_at AS "updatedAt"`
const latestJoin=`JOIN LATERAL (SELECT * FROM test_template_versions WHERE template_id=t.id ORDER BY version_number DESC LIMIT 1) v ON true`
const extBase=`id,title,url,source_note AS "sourceNote",created_at AS "createdAt"`

function checked<T>(schema:{safeParse(value:unknown):{success:true;data:T}|{success:false}},value:unknown):T {
  const parsed=schema.safeParse(value)
  if(!parsed.success)throw new TemplateError('INVALID_INPUT')
  return parsed.data
}

/**
 * Repository on caller-owned transaction. All writes lock the stable template first.
 * The shared PostgreSQL role is not RLS; actor scope predicates are mandatory.
 */
export function testTemplateRepository(client:PoolClient){
  async function assertActor(actor:TestTemplateActor){
    if(!templateIdSchema.safeParse(actor?.id).success||!['ADMIN','PSYCHOLOGIST'].includes(actor.role))throw new TemplateError('FORBIDDEN')
    const sql=actor.role==='ADMIN'?'SELECT 1 FROM admin_accounts WHERE id=$1':"SELECT 1 FROM users WHERE id=$1 AND role='PSYCHOLOGIST'"
    if((await client.query(sql,[actor.id])).rowCount!==1)throw new TemplateError('FORBIDDEN')
  }

  async function lockEditable(actor:TestTemplateActor,templateId:string){
    const id=checked(templateIdSchema,templateId)
    if((await client.query(`SELECT t.id FROM test_templates t WHERE ${editable} AND t.id=$3 FOR UPDATE`,
      [actor.role,actor.id,id])).rowCount!==1)throw new TemplateError('NOT_FOUND')
    return id
  }

  async function readDraft(actor:TestTemplateActor,id:string){
    const {rows}=await client.query<DraftRow>(`
      SELECT ${draftBase},d.instructions,d.questions
      FROM test_template_drafts d JOIN test_templates t ON t.id=d.template_id
      WHERE ${editable} AND t.id=$3
    `,[actor.role,actor.id,id])
    return rows[0]?draftDto(rows[0]):null
  }

  async function requiredDraft(actor:TestTemplateActor,id:string){
    const draft=await readDraft(actor,id)
    if(!draft)throw new TemplateError('NOT_FOUND')
    return draft
  }

  async function readPublished(actor:TestTemplateActor,id:string){
    const {rows}=await client.query<PublishedRow>(`
      SELECT ${pubBase},v.instructions,v.questions FROM test_template_versions v
      JOIN test_templates t ON t.id=v.template_id
      WHERE ${readable} AND v.id=$3
    `,[actor.role,actor.id,id])
    return rows[0]?publishedDto(rows[0]):null
  }

  async function latest(id:string){
    const {rows}=await client.query<{id:string;versionNumber:number}>(
      'SELECT id,version_number AS "versionNumber" FROM test_template_versions WHERE template_id=$1 ORDER BY version_number DESC LIMIT 1',[id])
    return rows[0]??null
  }

  async function createIdentity(actor:TestTemplateActor,copyAllowed:boolean,sourceVersionId:string|null){
    const id=randomUUID()
    const admin=actor.role==='ADMIN'
    await client.query(`INSERT INTO test_templates(id,scope,created_by_admin_id,owner_psychologist_id,copy_allowed,source_version_id)
      VALUES($1,$2,$3,$4,$5,$6)`,[id,admin?'GLOBAL':'PERSONAL',admin?actor.id:null,admin?null:actor.id,copyAllowed,sourceVersionId])
    return id
  }

  async function insertDraft(id:string,baseVersionId:string|null,content:DraftContent){
    await client.query(`INSERT INTO test_template_drafts(template_id,base_version_id,title,author,instructions,questions)
      VALUES($1,$2,$3,$4,$5,$6::jsonb)`,[id,baseVersionId,content.title,content.author,content.instructions,JSON.stringify(content.questions)])
  }

  async function pageOf<R,T>(actor:TestTemplateActor,input:PageInput,visibleSql:string,idField:'templateId'|'id',map:(row:R)=>T):Promise<Page<T>>{
    const {page,limit}=checked(pageSchema,input)
    // Only call with fixed module SQL fragments and fixed identifiers; values remain parameters.
    const {rows}=await client.query<{total:number;item:R|null}>(`
      WITH visible AS MATERIALIZED (${visibleSql}), selected AS (
        SELECT * FROM visible ORDER BY title,"${idField}" LIMIT $3 OFFSET $4
      )
      SELECT totals.total,CASE WHEN selected."${idField}" IS NULL THEN NULL ELSE row_to_json(selected) END AS item
      FROM (SELECT count(*)::int AS total FROM visible) totals LEFT JOIN selected ON true
      ORDER BY selected.title,selected."${idField}"
    `,[actor.role,actor.id,limit,(page-1)*limit])
    if(!rows[0])throw new Error('Catalog page count missing')
    return {items:rows.flatMap(row=>row.item===null?[]:[map(row.item)]),page,limit,total:rows[0].total}
  }

  return {
    async listPublished(actor:TestTemplateActor,input:PageInput){
      await assertActor(actor)
      return pageOf(actor,input,`SELECT ${pubBase},jsonb_array_length(v.questions) AS "questionCount"
        FROM test_templates t ${latestJoin} WHERE ${readable}`,'templateId',pubSummaryDto)
    },
    async getPublished(actor:TestTemplateActor,versionId:string){
      await assertActor(actor)
      const template=await readPublished(actor,checked(templateIdSchema,versionId))
      if(!template)throw new TemplateError('NOT_FOUND')
      return template
    },
    async listDrafts(actor:TestTemplateActor,input:PageInput){
      await assertActor(actor)
      return pageOf(actor,input,`SELECT ${draftBase},jsonb_array_length(d.questions) AS "questionCount"
        FROM test_templates t JOIN test_template_drafts d ON d.template_id=t.id WHERE ${editable}`,'templateId',draftSummaryDto)
    },
    async createBlankDraft(actor:TestTemplateActor,copyAllowed?:boolean){
      await assertActor(actor)
      if(actor.role==='ADMIN'?typeof copyAllowed!=='boolean':copyAllowed!==undefined)throw new TemplateError('INVALID_INPUT')
      const id=await createIdentity(actor,copyAllowed??false,null)
      await insertDraft(id,null,{title:'',author:'',instructions:'',questions:[]})
      return requiredDraft(actor,id)
    },
    async startDraft(actor:TestTemplateActor,templateId:string,expectedVersionId:string){
      await assertActor(actor)
      const id=await lockEditable(actor,templateId)
      const expected=checked(templateIdSchema,expectedVersionId)
      if(await readDraft(actor,id))throw new TemplateError('DRAFT_EXISTS')
      const current=await latest(id)
      if(!current||current.id!==expected)throw new TemplateError('VERSION_CONFLICT')
      const source=await readPublished(actor,current.id)
      if(!source)throw new Error('Current published version missing')
      await insertDraft(id,current.id,source)
      return requiredDraft(actor,id)
    },
    async getDraft(actor:TestTemplateActor,templateId:string){
      await assertActor(actor)
      return requiredDraft(actor,checked(templateIdSchema,templateId))
    },
    async saveDraft(actor:TestTemplateActor,templateId:string,input:SaveDraftInput){
      await assertActor(actor)
      const saved=checked(draftSaveSchema,input)
      const id=await lockEditable(actor,templateId)
      const draft=await requiredDraft(actor,id)
      if(draft.revision!==saved.expectedRevision||draft.baseVersionId!==saved.expectedBaseVersionId)throw new TemplateError('DRAFT_CONFLICT')
      const updated=await client.query(`UPDATE test_template_drafts SET revision=revision+1,title=$3,author=$4,instructions=$5,questions=$6::jsonb
        WHERE template_id=$1 AND revision=$2`,[id,saved.expectedRevision,saved.title,saved.author,saved.instructions,JSON.stringify(saved.questions)])
      if(updated.rowCount!==1)throw new TemplateError('DRAFT_CONFLICT')
      return requiredDraft(actor,id)
    },
    async publishDraft(actor:TestTemplateActor,templateId:string,expectedRevision:number,expectedBaseVersionId:string|null){
      await assertActor(actor)
      const revision=checked(revisionSchema,expectedRevision)
      const expectedBase=expectedBaseVersionId===null?null:checked(templateIdSchema,expectedBaseVersionId)
      const id=await lockEditable(actor,templateId)
      const draft=await requiredDraft(actor,id)
      if(draft.revision!==revision||draft.baseVersionId!==expectedBase)throw new TemplateError('DRAFT_CONFLICT')
      const current=await latest(id)
      if(draft.baseVersionId!==(current?.id??null))throw new TemplateError('VERSION_CONFLICT')
      const content=publicationContent({title:draft.title,author:draft.author,instructions:draft.instructions,questions:draft.questions})
      if(!content)throw new TemplateError('INVALID_INPUT')
      const versionId=randomUUID()
      await client.query(`INSERT INTO test_template_versions(id,template_id,version_number,title,author,instructions,questions)
        VALUES($1,$2,$3,$4,$5,$6,$7::jsonb)`,[versionId,id,(current?.versionNumber??0)+1,content.title,content.author,content.instructions,JSON.stringify(content.questions)])
      if((await client.query('DELETE FROM test_template_drafts WHERE template_id=$1 AND revision=$2',[id,revision])).rowCount!==1)
        throw new TemplateError('DRAFT_CONFLICT')
      const result=await readPublished(actor,versionId)
      if(!result)throw new Error('Published test template missing')
      return result
    },
    async setCopyPolicy(actor:TestTemplateActor,templateId:string,copyAllowed:boolean){
      await assertActor(actor)
      if(actor.role!=='ADMIN')throw new TemplateError('FORBIDDEN')
      if(typeof copyAllowed!=='boolean')throw new TemplateError('INVALID_INPUT')
      const id=await lockEditable(actor,templateId)
      await client.query('UPDATE test_templates SET copy_allowed=$2 WHERE id=$1',[id,copyAllowed])
      return {templateId:id,copyAllowed}
    },
    async copySharedVersion(actor:TestTemplateActor,versionId:string){
      await assertActor(actor)
      if(actor.role!=='PSYCHOLOGIST')throw new TemplateError('FORBIDDEN')
      const id=checked(templateIdSchema,versionId)
      // Policy is checked under the same source template lock used by setCopyPolicy.
      const source=(await client.query<PublishedRow>(`
        SELECT ${pubBase},v.instructions,v.questions FROM test_template_versions v
        JOIN test_templates t ON t.id=v.template_id
        WHERE v.id=$1 AND t.scope='GLOBAL' AND t.copy_allowed FOR UPDATE OF t
      `,[id])).rows[0]
      if(!source)throw new TemplateError('NOT_FOUND')
      const ownId=await createIdentity(actor,false,id)
      await insertDraft(ownId,null,{title:source.title,author:source.author,instructions:source.instructions,
        questions:source.questions.map(q=>({...q,id:randomUUID()}))})
      return requiredDraft(actor,ownId)
    },
    async listExternalLinks(actor:TestTemplateActor,input:PageInput){
      await assertActor(actor)
      if(actor.role!=='PSYCHOLOGIST')throw new TemplateError('FORBIDDEN')
      return pageOf(actor,input,`SELECT ${extBase} FROM external_test_links
        WHERE $1::text='PSYCHOLOGIST' AND owner_psychologist_id=$2::uuid`,'id',externalDto)
    },
    async createExternalLink(actor:TestTemplateActor,input:ExternalLinkInput){
      await assertActor(actor)
      if(actor.role!=='PSYCHOLOGIST')throw new TemplateError('FORBIDDEN')
      const link=checked(externalLinkSchema,input)
      const {rows}=await client.query<ExternalRow>(`
        INSERT INTO external_test_links(id,owner_psychologist_id,title,url,source_note)
        VALUES($1,$2,$3,$4,$5) RETURNING ${extBase}
      `,[randomUUID(),actor.id,link.title,link.url,link.sourceNote])
      return externalDto(rows[0])
    },
  }
}

export type TestTemplateRepository=ReturnType<typeof testTemplateRepository>
export async function withTestTemplateTransaction<T>(pool:Pool,run:(repo:TestTemplateRepository,client:PoolClient)=>Promise<T>):Promise<T>{
  const client=await pool.connect()
  let discard=false
  try{
    await client.query('BEGIN ISOLATION LEVEL READ COMMITTED')
    await client.query("SET LOCAL lock_timeout='5s'")
    await client.query("SET LOCAL statement_timeout='10s'")
    const value=await run(testTemplateRepository(client),client)
    if((await client.query('COMMIT')).command!=='COMMIT')throw new Error('Catalog transaction did not commit')
    return value
  }catch(error){
    try{await client.query('ROLLBACK')}catch{discard=true}
    throw error
  }finally{client.release(discard)}
}
