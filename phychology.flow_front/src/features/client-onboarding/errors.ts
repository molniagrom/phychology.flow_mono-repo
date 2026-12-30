import {ApiError} from '@/shared/api/http'
import type {ClientCopy} from './copy'
export function errorMessage(copy:ClientCopy,error:unknown,unknown=copy.failed){
 if(!(error instanceof ApiError))return unknown
 if(error.status===404)return copy.unavailable
 if(error.status===401)return copy.credentials
 if(error.status===403||error.status===409)return copy.changed
 if(error.status===429)return copy.limited
 if(error.status===422||error.status===400)return copy.invalid
 return error.status>=500?unknown:copy.failed
}
export function uncertain(error:unknown){return !(error instanceof ApiError)||error.status>=500}
