import { useOutletContext } from 'react-router'
import type { Admin } from '@/entities/admin-session'
import type { Language } from '@/shared/i18n'
import { TemplateWorkspace } from '@/features/manage-test-templates'

export function AdminTestTemplatesPage({language}:{language:Language}){
 const admin=useOutletContext<Admin&{sessionVerified:boolean}>()
 return <TemplateWorkspace key={admin.id} actor={{role:'ADMIN',id:admin.id}} language={language} verified={admin.sessionVerified}/>
}