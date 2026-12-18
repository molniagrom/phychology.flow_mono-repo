export type Client = { id: string; name: string; session: string; progress: number }
export type Task = { id: string; title: string; clientId: string; day: 'today' | 'tomorrow'; completed: boolean; icon: 'sprout' | 'heart' | 'brain' }
export type Snapshot = { clients: Client[]; tasks: Task[] }
export interface TherapyService {
  load(): Promise<Snapshot>
  saveClient(input: Omit<Client, 'id' | 'progress'> & { id?: string }): Promise<Snapshot>
  saveTask(input: Omit<Task, 'id'> & { id?: string }): Promise<Snapshot>
  toggleTask(id: string): Promise<Snapshot>
  removeClient(id: string): Promise<Snapshot>
  removeTask(id: string): Promise<Snapshot>
}
