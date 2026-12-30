import { seed } from './mockData'
import { registerDemoReset } from './demoLifecycle'
import type { Snapshot, TherapyService } from './types'
let data = structuredClone(seed)
export function resetMockTherapy() { data = structuredClone(seed) }
registerDemoReset(resetMockTherapy)
const copy = () => structuredClone(data)
const pause = () => new Promise<void>(resolve => window.setTimeout(resolve, 180))
export const mockTherapyService: TherapyService = {
  async load() { await pause(); return copy() },
  async saveClient(input) {
    await pause()
    if (input.session && (!/^\d{4}-\d{2}-\d{2}$/.test(input.session) || !Number.isFinite(Date.parse(input.session)) || new Date(input.session).toISOString().slice(0, 10) !== input.session)) throw new Error('invalid-date')
    if (!input.name.trim() || input.name.trim().length > 60) throw new Error('invalid-name')
    if (input.id) {
      if (!data.clients.some(c => c.id === input.id)) throw new Error('missing-client')
      data = { ...data, clients: data.clients.map(c => c.id === input.id ? { ...c, name: input.name.trim(), session: input.session } : c) }
    } else data = { ...data, clients: [...data.clients, { ...input, name: input.name.trim(), id: crypto.randomUUID(), progress: 0 }] }
    return copy()
  },
  async saveTask(input) {
    await pause()
    if (!input.title.trim() || input.title.trim().length > 100 || !data.clients.some(c => c.id === input.clientId)) throw new Error('invalid-task')
    if (input.id && !data.tasks.some(t => t.id === input.id)) throw new Error('missing-task')
    const task = { ...input, title: input.title.trim(), id: input.id ?? crypto.randomUUID() }
    data = { ...data, tasks: input.id ? data.tasks.map(t => t.id === input.id ? task : t) : [...data.tasks, task] }
    return copy()
  },
  async toggleTask(id) {
    await pause()
    if (!data.tasks.some(t => t.id === id)) throw new Error('missing-task')
    data = { ...data, tasks: data.tasks.map(t => t.id === id ? { ...t, completed: !t.completed } : t) }
    return copy()
  },
  async removeClient(id) {
    await pause()
    data = { clients: data.clients.filter(c => c.id !== id), tasks: data.tasks.filter(t => t.clientId !== id) }
    return copy()
  },
  async removeTask(id) { await pause(); data = { ...data, tasks: data.tasks.filter(t => t.id !== id) }; return copy() },
}
export const weeklyCompletion = [45, 58, 64, 70]
export const historicalMetrics = { sessions: 9, assignments: 34 }
export type { Snapshot }

