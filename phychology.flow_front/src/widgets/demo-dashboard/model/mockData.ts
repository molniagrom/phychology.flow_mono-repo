import type { Snapshot } from './types'
export const seed: Snapshot = {
  clients: [
    { id: 'maria', name: 'Мария К.', session: '2026-12-10', progress: 80 },
    { id: 'alex', name: 'Алексей В.', session: '2026-12-12', progress: 60 },
    { id: 'elena', name: 'Елена С.', session: '2026-12-15', progress: 100 },
    { id: 'igor', name: 'Игорь П.', session: '', progress: 40 },
    ...['Анна Л.', 'Денис М.', 'Ольга Р.', 'Павел Т.', 'Ирина Н.', 'Роман Д.', 'Юлия А.', 'Никита Б.'].map((name, i) => ({ id: `demo-${i}`, name, session: '', progress: [60, 80, 40, 100][i % 4] })),
  ],
  tasks: [
    { id: 'thoughts', title: 'Дневник мыслей', clientId: 'maria', day: 'today', completed: false, icon: 'sprout' },
    { id: 'kindness', title: 'Практика самосострадания', clientId: 'alex', day: 'today', completed: false, icon: 'heart' },
    { id: 'emotions', title: 'Анализ эмоций за неделю', clientId: 'elena', day: 'today', completed: true, icon: 'brain' },
    { id: 'awareness', title: 'Упражнение на осознанность', clientId: 'igor', day: 'tomorrow', completed: false, icon: 'sprout' },
  ],
}
