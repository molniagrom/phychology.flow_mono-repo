import {deleteSavedDraft,DraftDeletionError,type DraftDeletionMetadata} from './draft-deletion.service.js'
import {reviewedImportService} from './reviewed-import.service.js'
import {blockedUrlProjection,externalUrlBlocked,lockExternalUrl} from '../external-test-catalog/url-block.js'
import {authorizePsychSession} from '../auth/psych-lock.service.js'
import {hashSessionToken,isSessionToken} from '../auth/session.js'
import {AuthError} from '../auth/auth.errors.js'
import { randomUUID } from 'node:crypto'
import type { Pool, PoolClient } from 'pg'
import type { ProtocolActor } from '../protocols/protocol.repository.js'
import {
  templateIdSchema,pageSchema,draftSaveSchema,draftDeleteSchema,revisionSchema,publicationContent,externalLinkSchema,
  type PageInput,type SaveDraftInput,type DeleteDraftInput,type ReviewedImportInput,type Question,type DraftContent,type ExternalLinkInput,type ScoringPreviewInput,
} from './test-template.schemas.js'

import {type DraftScoringPlan,type PublishedScoringPlan} from './scoring-authoring.schemas.js'
import {validateScoringPlan,bindScoringPlan,unbindScoringPlan,previewScoringPlan,scoringKind} from './scoring-authoring.service.js'
import {ScoringError} from '../therapy-domain/scoring.js'
export type TestTemplateActor=ProtocolActor
export type Scope='GLOBAL'|'PERSONAL'
type Common={templateId:string;scope:Scope;sourceVersionId:string|null;copyAllowed:boolean;kind:'UNSCORED'|'SCORED';title:string;author:string}
export type PublishedTestTemplate=Common & {versionId:string;versionNumber:number;instructions:string;questions:Question[];publishedAt:string;scoringPlan?:PublishedScoringPlan|null}
export type TestTemplateDraft=Common & {revision:number;baseVersionId:string|null;instructions:string;questions:Question[];updatedAt:string;scoringPlan?:DraftScoringPlan|null}
export type PublishedSummary=Omit<PublishedTestTemplate,'instructions'|'questions'|'scoringPlan'> & {questionCount:number}
export type DraftSummary=Omit<TestTemplateDraft,'instructions'|'questions'|'scoringPlan'> & {questionCount:number}
export type ExternalTestLink={id:string;title:string;sourceNote:string;createdAt:string}&({url:string;linkStatus?:never}|{url?:never;linkStatus:'BLOCKED'})
export type Page<T>={items:T[];page:number;limit:number;total:number}
export type TemplateErrorCode='INVALID_INPUT'|'FORBIDDEN'|'NOT_FOUND'|'DRAFT_EXISTS'|'DRAFT_CONFLICT'|'VERSION_CONFLICT'|'SCORING_COPY_CONFIRMATION_REQUIRED'
export class TemplateError extends Error {
  constructor(public readonly code:TemplateErrorCode){super(code)}
}

type TimedRow<T,K extends keyof T>=Omit<T,K>&Record<K,Date|string>
type PublishedRow=TimedRow<PublishedTestTemplate,'publishedAt'>&{scoringAuthor?:boolean}
type DraftRow=TimedRow<TestTemplateDraft,'updatedAt'>&{scoringAuthor?:boolean}
type ExternalRow={id:string;title:string;url:string;sourceNote:string;createdAt:Date|string;blocked:boolean}
const iso=(value:Date|string)=>new Date(value).toISOString()
const publishedDto=({scoringAuthor,scoringPlan,...row}:PublishedRow):PublishedTestTemplate=>({...row,publishedAt:iso(row.publishedAt),...(scoringAuthor?{scoringPlan:boundStoredPlan(scoringPlan??null,row.versionId,row.questions)}:{})})
const draftDto=({scoringAuthor,scoringPlan,...row}:DraftRow):TestTemplateDraft=>({...row,updatedAt:iso(row.updatedAt),...(scoringAuthor?{scoringPlan:checkedPlan(scoringPlan??null,row.questions)}:{})})
const externalDto=({blocked,url,...row}:ExternalRow):ExternalTestLink=>({...row,createdAt:iso(row.createdAt),...(blocked?{linkStatus:'BLOCKED' as const}:{url})})
const pubSummaryDto=(row:TimedRow<PublishedSummary,'publishedAt'>):PublishedSummary=>({...row,publishedAt:iso(row.publishedAt)})
const draftSummaryDto=(row:TimedRow<DraftSummary,'updatedAt'>):DraftSummary=>({...row,updatedAt:iso(row.updatedAt)})

const readable=`(t.scope='GLOBAL' OR ($1::text='PSYCHOLOGIST' AND t.scope='PERSONAL' AND t.owner_psychologist_id=$2::uuid))`
const editable=`(($1::text='ADMIN' AND t.scope='GLOBAL') OR ($1::text='PSYCHOLOGIST' AND t.scope='PERSONAL' AND t.owner_psychologist_id=$2::uuid))`
const scoringAuthor=`(($1::text='ADMIN' AND t.created_by_admin_id=$2::uuid) OR ($1::text='PSYCHOLOGIST' AND t.owner_psychologist_id=$2::uuid))`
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

function boundStoredPlan(raw:unknown,versionId:string,questions:Question[]){
  try{return bindScoringPlan(checkedPlan(unbindScoringPlan(raw,versionId),questions),versionId)}catch(error){if(error instanceof ScoringError)throw new TemplateError('INVALID_INPUT');throw error}
}
function checkedPlan(plan:unknown,questions:Question[]){
  try{return validateScoringPlan(plan,questions)}catch(error){if(error instanceof ScoringError)throw new TemplateError('INVALID_INPUT');throw error}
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
      SELECT ${draftBase},d.instructions,d.questions,${scoringAuthor} AS "scoringAuthor",CASE WHEN ${scoringAuthor} THEN d.scoring_plan ELSE NULL END AS "scoringPlan"
      FROM test_template_drafts d JOIN test_templates t ON t.id=d.template_id
      WHERE ${editable} AND t.id=$3 AND (d.kind='UNSCORED' OR ${scoringAuthor})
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
      SELECT ${pubBase},v.instructions,v.questions,${scoringAuthor} AS "scoringAuthor",CASE WHEN ${scoringAuthor} THEN v.scoring_plan ELSE NULL END AS "scoringPlan" FROM test_template_versions v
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

  async function insertDraft(id:string,baseVersionId:string|null,content:DraftContent,plan:DraftScoringPlan|null=null){
    const floor=await client.query<{draft_revision_floor:number}>('SELECT draft_revision_floor FROM test_templates WHERE id=$1 FOR UPDATE',[id])
    if(floor.rows[0]?.draft_revision_floor===2147483647)throw new TemplateError('DRAFT_CONFLICT')
    await client.query(`INSERT INTO test_template_drafts(template_id,base_version_id,title,author,instructions,questions,kind,scoring_plan)
      VALUES($1,$2,$3,$4,$5,$6::jsonb,$7,$8::jsonb)`,[id,baseVersionId,content.title,content.author,content.instructions,JSON.stringify(content.questions),scoringKind(plan),plan===null?null:JSON.stringify(plan)])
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
    authorizePsych:(token:unknown,owner:string)=>authorizePsychSession(client,token,owner),
    async authorizeAdminDeletion(token:unknown,owner:string){
      const denied=()=>new AuthError(401,'UNAUTHENTICATED','Authentication required')
      if(!isSessionToken(token))throw denied()
      const hash=hashSessionToken(token)
      if(!(await client.query('SELECT id FROM admin_accounts WHERE id=$1 FOR SHARE',[owner])).rowCount)throw denied()
      if(!(await client.query('SELECT id FROM admin_sessions WHERE admin_id=$1 AND token_hash=$2 FOR SHARE',[owner,hash])).rowCount)throw denied()
      if(!(await client.query(`SELECT 1 FROM admin_sessions WHERE admin_id=$1 AND token_hash=$2
        AND revoked_at IS NULL AND expires_at>clock_timestamp() AND last_activity_at>clock_timestamp()-interval '15 minutes'`,[owner,hash])).rowCount)throw denied()
    },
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
        FROM test_templates t JOIN test_template_drafts d ON d.template_id=t.id WHERE ${editable} AND (d.kind='UNSCORED' OR ${scoringAuthor})`,'templateId',draftSummaryDto)
    },
    async importReviewed(actor:TestTemplateActor,input:ReviewedImportInput){
      await assertActor(actor)
      return reviewedImportService(client,async(current,content)=>{
        const id=await createIdentity(current,false,null)
        await insertDraft(id,null,content)
        return requiredDraft(current,id)
      })(actor,input)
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
      if((await client.query('SELECT 1 FROM test_template_drafts WHERE template_id=$1',[id])).rowCount)throw new TemplateError('DRAFT_EXISTS')
      const current=await latest(id)
      if(!current||current.id!==expected)throw new TemplateError('VERSION_CONFLICT')
      const source=await readPublished(actor,current.id)
      if(!source)throw new Error('Current published version missing')
      if(source.kind==='SCORED'&&source.scoringPlan===undefined)throw new TemplateError('NOT_FOUND')
      await insertDraft(id,current.id,source,unbindScoringPlan(source.scoringPlan??null,current.id))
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
      if(draft.revision>=2147483647||draft.revision!==saved.expectedRevision||draft.baseVersionId!==saved.expectedBaseVersionId)throw new TemplateError('DRAFT_CONFLICT')
      if(saved.scoringPlan!==undefined&&draft.scoringPlan===undefined)throw new TemplateError('FORBIDDEN')
      const plan=checkedPlan(saved.scoringPlan===undefined?draft.scoringPlan??null:saved.scoringPlan,saved.questions)
      const updated=await client.query(`UPDATE test_template_drafts SET revision=revision+1,title=$3,author=$4,instructions=$5,questions=$6::jsonb,kind=$7,scoring_plan=$8::jsonb
        WHERE template_id=$1 AND revision=$2`,[id,saved.expectedRevision,saved.title,saved.author,saved.instructions,JSON.stringify(saved.questions),scoringKind(plan),plan===null?null:JSON.stringify(plan)])
      if(updated.rowCount!==1)throw new TemplateError('DRAFT_CONFLICT')
      return requiredDraft(actor,id)
    },
    async deleteDraft(actor:TestTemplateActor,templateId:string,input:DeleteDraftInput){
      await assertActor(actor)
      const expected=checked(draftDeleteSchema,input)
      try{
        return await deleteSavedDraft({
          lock:()=>lockEditable(actor,templateId),
          read:async id=>{
            const {rows}=await client.query<DraftDeletionMetadata>(`
              SELECT d.revision,d.base_version_id AS "baseVersionId"
              FROM test_template_drafts d JOIN test_templates t ON t.id=d.template_id
              WHERE ${editable} AND t.id=$3 AND (d.kind='UNSCORED' OR ${scoringAuthor})
            `,[actor.role,actor.id,id])
            return rows[0]??null
          },
          remove:async(id,match)=>{
            const {rows}=await client.query<{templateId:string;deletedRevision:number;baseVersionId:string|null}>(
              'DELETE FROM test_template_drafts WHERE template_id=$1 AND revision=$2 AND base_version_id IS NOT DISTINCT FROM $3::uuid RETURNING template_id AS "templateId",revision AS "deletedRevision",base_version_id AS "baseVersionId"',
              [id,match.expectedRevision,match.expectedBaseVersionId])
            return rows[0]
          }
        },expected)
      }catch(error){if(error instanceof DraftDeletionError)throw new TemplateError(error.code);throw error}
    },
    async previewScoring(actor:TestTemplateActor,templateId:string,input:ScoringPreviewInput){
      await assertActor(actor)
      const id=await lockEditable(actor,templateId),draft=await requiredDraft(actor,id)
      if(draft.scoringPlan===undefined)throw new TemplateError('NOT_FOUND')
      if(draft.revision!==input.expectedRevision||draft.baseVersionId!==input.expectedBaseVersionId)throw new TemplateError('DRAFT_CONFLICT')
      const content=publicationContent({title:draft.title,author:draft.author,instructions:draft.instructions,questions:draft.questions})
      if(!content||input.answers.some(answer=>answer.type==='TEXT'))throw new TemplateError('INVALID_INPUT')
      try{return previewScoringPlan(draft.scoringPlan,content.questions,input.answers)}
      catch(error){if(error instanceof ScoringError)throw new TemplateError('INVALID_INPUT');throw error}
    },
    async publishDraft(actor:TestTemplateActor,templateId:string,expectedRevision:number,expectedBaseVersionId:string|null,confirmScoringCopyAllowed?:true){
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
      const plan=checkedPlan(draft.scoringPlan??null,content.questions),bound=bindScoringPlan(plan,versionId)
      if(plan!==null&&draft.scope==='GLOBAL'&&draft.copyAllowed&&confirmScoringCopyAllowed!==true)throw new TemplateError('SCORING_COPY_CONFIRMATION_REQUIRED')
      await client.query(`INSERT INTO test_template_versions(id,template_id,version_number,title,author,instructions,questions,kind,scoring_plan)
        VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9::jsonb)`,[versionId,id,(current?.versionNumber??0)+1,content.title,content.author,content.instructions,JSON.stringify(content.questions),scoringKind(plan),bound===null?null:JSON.stringify(bound)])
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
      const policy=await client.query(`SELECT 1 FROM test_templates t WHERE t.id=$1 AND (t.created_by_admin_id=$2 OR (NOT EXISTS(SELECT 1 FROM test_template_versions v WHERE v.template_id=t.id AND v.kind='SCORED') AND NOT EXISTS(SELECT 1 FROM test_template_drafts d WHERE d.template_id=t.id AND d.kind='SCORED')))`,[id,actor.id])
      if(!policy.rowCount)throw new TemplateError('FORBIDDEN')
      await client.query('UPDATE test_templates SET copy_allowed=$2 WHERE id=$1',[id,copyAllowed])
      return {templateId:id,copyAllowed}
    },
    async copySharedVersion(actor:TestTemplateActor,versionId:string){
      await assertActor(actor)
      if(actor.role!=='PSYCHOLOGIST')throw new TemplateError('FORBIDDEN')
      const id=checked(templateIdSchema,versionId)
      // Policy is checked under the same source template lock used by setCopyPolicy.
      const source=(await client.query<PublishedRow>(`
        SELECT ${pubBase},v.instructions,v.questions,v.scoring_plan AS "scoringPlan" FROM test_template_versions v
        JOIN test_templates t ON t.id=v.template_id
        WHERE v.id=$1 AND t.scope='GLOBAL' AND t.copy_allowed FOR UPDATE OF t
      `,[id])).rows[0]
      if(!source)throw new TemplateError('NOT_FOUND')
      const ownId=await createIdentity(actor,false,id)
      const map=new Map(source.questions.map(q=>[q.id,randomUUID()]))
      const questions=source.questions.map(q=>({...q,id:map.get(q.id)!}))
      const sourcePlan=unbindScoringPlan(source.scoringPlan??null,source.versionId)
      const plan=sourcePlan===null?null:{...sourcePlan,scales:sourcePlan.scales.map(scale=>({...scale,id:randomUUID(),terms:scale.terms.map(term=>({...term,questionId:map.get(term.questionId)!}))}))}
      await insertDraft(ownId,null,{title:source.title,author:source.author,instructions:source.instructions,questions},checkedPlan(plan,questions))
      return requiredDraft(actor,ownId)
    },
    async listExternalLinks(actor:TestTemplateActor,input:PageInput){
      await assertActor(actor)
      if(actor.role!=='PSYCHOLOGIST')throw new TemplateError('FORBIDDEN')
      return pageOf(actor,input,`SELECT ${extBase},${blockedUrlProjection('external_test_links.url')} AS blocked FROM external_test_links
        WHERE $1::text='PSYCHOLOGIST' AND owner_psychologist_id=$2::uuid`,'id',externalDto)
    },
    async createExternalLink(actor:TestTemplateActor,input:ExternalLinkInput){
      await assertActor(actor)
      if(actor.role!=='PSYCHOLOGIST')throw new TemplateError('FORBIDDEN')
      const link=checked(externalLinkSchema,input)
      await lockExternalUrl(client,link.url)
      if(await externalUrlBlocked(client,link.url))throw new AuthError(409,'EXTERNAL_URL_BLOCKED','External URL blocked')
      const {rows}=await client.query<ExternalRow>(`
        INSERT INTO external_test_links(id,owner_psychologist_id,title,url,source_note)
        VALUES($1,$2,$3,$4,$5) RETURNING ${extBase},false AS blocked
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
