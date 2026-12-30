const ru = {
  title: 'Тесты и история Т‑0', kicker: 'Локальный прототип · DEV',
  disclaimer: 'Только вымышленные примеры для обсуждения сценария. Здесь нет реальных карточек, подключений к API или сохранения данных.',
  assignments: 'Назначенный тест', history: 'История Т‑0',
  test: 'Демонстрационный тест А', questionnaire: 'Демонстрационная анкета Б',
  series: 'Серия прохождений', date: 'Плановая дата', stage: 'Этап', version: 'Версия формы',
  assigned: 'Назначен', next: 'Следующее прохождение', completed: 'Завершено',
  progress: (done: number, total: number) => `${done} из ${total}`,
  scale: (id: string) => `Шкала ${id}`,
  noScore: 'Анкета без баллов', noScoreDescription: 'У анкеты нет числового результата. Она не создаёт нулевую точку на графике.',
  details: 'Подробности результата', showDetails: 'Открыть результат', closeDetails: 'Закрыть результат',
  actualDate: 'Дата прохождения', numeric: 'Числовые результаты',
  scoreExplanation: 'Баллы вымышлены для примера. Клинических расшифровок и выводов нет.',
  historyHelp: 'Одна строка на завершённое прохождение. Баллы разных шкал и версий не объединяются.',
  assignmentHelp: 'Тест уже назначен. Этот экран не определяет, как происходит первое назначение.',
  detailHelp: 'Просмотр завершённого примера, без изменения или повторного зачёта прохождения.',
  language: 'Язык',
}

const en: typeof ru = {
  title: 'Tests and T‑0 history', kicker: 'Local prototype · DEV',
  disclaimer: 'Fictional examples for discussion only. No real client records, API calls or data saving.',
  assignments: 'Assigned test', history: 'T‑0 history',
  test: 'Example test A', questionnaire: 'Example questionnaire B',
  series: 'Test series', date: 'Planned date', stage: 'Stage', version: 'Form version',
  assigned: 'Assigned', next: 'Next attempt', completed: 'Completed',
  progress: (done, total) => `${done} of ${total}`,
  scale: id => `Scale ${id}`,
  noScore: 'Unscored questionnaire', noScoreDescription: 'This questionnaire has no numeric result. It does not create a zero point on a chart.',
  details: 'Result details', showDetails: 'View result', closeDetails: 'Close result',
  actualDate: 'Completion date', numeric: 'Numeric results',
  scoreExplanation: 'Scores are fictional examples. No clinical interpretations or conclusions are provided.',
  historyHelp: 'One row per completed attempt. Scores from different scales and versions are not combined.',
  assignmentHelp: 'The test is already assigned. This screen does not define how the first assignment happens.',
  detailHelp: 'View a completed example without editing or counting it again.',
  language: 'Language',
}

export const previewCopy = { ru, en }
