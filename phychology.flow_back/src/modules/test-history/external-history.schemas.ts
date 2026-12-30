import {z} from 'zod'
import {assignmentId} from '../test-assignments/assignment.schemas.js'
import {externalValues} from '../external-results/external.schemas.js'
import {civilDate,canonicalZone} from './manual-history.schemas.js'
export const externalHistoricalCreate=z.strictObject({
  clientRequestId:assignmentId,methodVersionId:assignmentId,protocolVersionId:assignmentId,stageId:assignmentId,
  date:civilDate,timeZone:canonicalZone,visibility:z.enum(['OWNER_ONLY','CLIENT_VISIBLE']),values:externalValues
})
export type ExternalHistoricalCreate=z.output<typeof externalHistoricalCreate>
