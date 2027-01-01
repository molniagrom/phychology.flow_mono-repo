import type {VersionRow,CardRow,BlockRow} from './catalog.repository.js'
export function versionDto(v:VersionRow,admin:boolean){const {blocked,url,...rest}=v;return {...rest,publishedAt:new Date(v.publishedAt).toISOString(),availability:blocked?'BLOCKED' as const:'AVAILABLE' as const,...(admin||!blocked?{url}:{})}}
export function cardDto(c:CardRow){return {...c,version:c.version?versionDto(c.version,true):null}}
export function blockDto(b:BlockRow){return {...b,blockedAt:new Date(b.blockedAt).toISOString(),releasedAt:b.releasedAt?new Date(b.releasedAt).toISOString():null}}
