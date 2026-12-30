import {z} from 'zod'
import {request} from '../../../shared/api/http.ts'
import {decode} from '../../../shared/api/validation.ts'
import {psychologistHomeSchema} from '../model/schemas.ts'
export async function readPsychologistHome(actorId:string,signal?:AbortSignal){
 const exact=z.uuid().parse(actorId)
 return decode(psychologistHomeSchema,await request('/psychologist/dashboard',{signal,headers:{'X-Expected-Psychologist-Id':exact},redirect:'error',referrerPolicy:'no-referrer'}))
}