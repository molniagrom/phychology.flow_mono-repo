import { useState } from 'react'
import { EditorForm, Modal, type Editor } from './mobile/Editor'
import { mobileCopy } from '../model/mobileCopy'
import type { Language } from '@/shared/i18n'
import type { useTherapy } from '../model/useTherapy'
import type { Task } from '../model/types'
export function DashboardEditor({ editor, close, therapy, language, success }: { editor: Editor; close: () => void; therapy: ReturnType<typeof useTherapy>; language: Language; success: (message: string) => void }) {
  const copy = mobileCopy[language]
  const [failed, setFailed] = useState(false)
  const { data, busy, service, mutate } = therapy
  if (!data || (editor.kind !== 'client' && editor.kind !== 'task')) return null
  async function save(input: { name: string; session: string; title: string; clientId: string; day: Task['day'] }) {
    const ok = await mutate(() => editor.kind === 'client' ? service.saveClient({ id: editor.client?.id, name: input.name, session: input.session }) : service.saveTask({ id: editor.kind === 'task' ? editor.task?.id : undefined, title: input.title, clientId: input.clientId, day: input.day, completed: editor.kind === 'task' ? editor.task?.completed ?? false : false, icon: editor.kind === 'task' ? editor.task?.icon ?? 'sprout' : 'sprout' }))
    setFailed(!ok)
    if (ok) { success(copy.saved); close() }
  }
  async function remove() {
    const ok = await mutate(() => editor.kind === 'client' && editor.client ? service.removeClient(editor.client.id) : editor.kind === 'task' && editor.task ? service.removeTask(editor.task.id) : Promise.reject())
    setFailed(!ok)
    if (ok) { success(copy.saved); close() }
  }
  const title = editor.kind === 'client' ? editor.client ? copy.editClient : copy.addClient : editor.task ? copy.editTask : copy.newTask
  return <Modal title={title} copy={copy} busy={busy} close={close} className="site-dialog dashboard-editor"><EditorForm editor={editor} data={data} copy={copy} busy={busy} save={save} remove={remove}/>{failed && <p role="alert">{copy.error}</p>}</Modal>
}
