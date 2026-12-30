import type { Language } from '@/shared/i18n'

const ru = {
  home: 'Главная', clients: 'Клиенты', assignments: 'Задания', templates: 'Шаблоны', analytics: 'Аналитика', protocols: 'Мои протоколы', protocolsMobile: 'Протоколы', tests: 'Тесты', settings: 'Настройки',
  search: 'Поиск по клиентам, заданиям, заметкам...', notifications: 'Уведомления',
  specialist: 'Психолог', name: 'Алина Гроза', welcome: 'С возвращением, Алина!', signOut: 'Выйти',
  summary: 'Вся работа с клиентами и заданиями — в одном месте.', addClient: 'Добавить клиента',
  metrics: ['Активных клиентов', 'Активных задания', 'Среднее выполнение', 'Сессий на этой неделе'],
  myClients: 'Демо-клиенты', allClients: 'Карточки клиентов', nextSession: 'Следующая сессия', notScheduled: 'не назначена',
  clientNames: ['Мария К.', 'Алексей В.', 'Елена С.', 'Игорь П.'],
  sessions: ['10 дек', '12 дек', '15 дек'],
  todayAssignments: 'Задания на сегодня', allAssignments: 'Все задания', today: 'Сегодня', completed: 'Выполнено',
  taskNames: ['Дневник мыслей', 'Практика самосострадания', 'Анализ эмоций за неделю'],
  quickActions: 'Быстрые действия',
  actions: ['Создать задание', 'Использовать шаблон', 'Запланировать сессию', 'Посмотреть отчёт'],
  proBody: 'Больше возможностей для вашей практики', upgrade: 'Улучшить тариф',
  promoTitle: 'Экономьте время на рутинных задачах',
  promoBody: 'Используйте готовые шаблоны заданий, отслеживайте прогресс и держите фокус на работе с клиентами.',
  demoNotice: 'Эта функция появится после подключения логики кабинета.', noMatches: 'Совпадений в демоданных нет.',
  demoDataNotice: 'Здесь клиенты, задания и показатели — демонстрационные данные. Реальные карточки с приглашениями находятся в разделе «Клиенты».',
  progressInfo: 'Средний процент выполнения клиентских заданий.',
}

const en: typeof ru = {
  home: 'Home', clients: 'Clients', assignments: 'Assignments', templates: 'Templates', analytics: 'Analytics', protocols: 'My protocols', protocolsMobile: 'Protocols', tests: 'Tests', settings: 'Settings',
  search: 'Search clients, assignments, and notes…', notifications: 'Notifications',
  specialist: 'Psychologist', name: 'Alina Groza', welcome: 'Welcome back, Alina!', signOut: 'Sign out',
  summary: 'Manage your clients and assignments in one place.', addClient: 'Add a client',
  metrics: ['Active clients', 'Active assignments', 'Average completion', 'Sessions this week'],
  myClients: 'Demo clients', allClients: 'Client cards', nextSession: 'Next session', notScheduled: 'not scheduled',
  clientNames: ['Maria K.', 'Alexey V.', 'Elena S.', 'Igor P.'],
  sessions: ['Dec 10', 'Dec 12', 'Dec 15'],
  todayAssignments: 'Today’s assignments', allAssignments: 'All assignments', today: 'Today', completed: 'Completed',
  taskNames: ['Thought diary', 'Self-compassion practice', 'Weekly emotion review'],
  quickActions: 'Quick actions',
  actions: ['Create an assignment', 'Use a template', 'Schedule a session', 'View a report'],
  proBody: 'More tools for your practice', upgrade: 'Upgrade plan',
  promoTitle: 'Save time on routine work',
  promoBody: 'Use assignment templates, track progress, and focus on working with clients.',
  demoNotice: 'This feature will be available when the dashboard is connected.', noMatches: 'No matches in the demo data.',
  demoDataNotice: 'The clients, assignments, and metrics here are demo data. Real invitation cards are in Clients.',
  progressInfo: 'Average completion rate across client assignments.',
}

export const dashboardCopy: Record<Language, typeof ru> = { ru, en }
