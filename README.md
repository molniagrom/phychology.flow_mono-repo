# phychology.flow

Общий репозиторий фронтенда и бэкенда.

- `phychology.flow_front/` — React, TypeScript и Vite.
- `phychology.flow_back/` — Express API и PostgreSQL.

## Локальный запуск

Запускайте приложения в двух терминалах из корня репозитория:

```powershell
cd phychology.flow_front
npm ci
npm run dev
```

```powershell
cd phychology.flow_back
npm ci
# При первом запуске создайте .env по .env.example и настройте PostgreSQL.
npm run dev
```

Подробные настройки, миграции и команды описаны в README каждого проекта.
Локальные `.env`, зависимости и результаты сборки исключены из Git.

## История переноса

Структура приведена к общему репозиторию согласно шагу 1.1 дорожной карты:
https://ai-micro-saas-roadmap.onrender.com/.
Оба проекта сохранены в исходных папках, вложенные Git-репозитории заменены
единым репозиторием. История до переноса доступна в прежних репозиториях:

- https://github.com/molniagrom/phychology.flow_front (исходный коммит `0c09736`)
- https://github.com/molniagrom/phychology.flow_back (исходный коммит `e16ce58`)
