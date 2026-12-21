# BACK-04 · Вход, проверка и выход

[Все этапы](../admin-backend-plan.md) · [Контракт API](../admin-backend-plan.md#контракт-первой-версии) · Назад [BACK-03](BACK-03.md) · Далее [BACK-05](BACK-05.md)

**Запланировано** · Рабочий каталог — [phychology.flow_back](../../phychology.flow_back/). Команды и пути приведены относительно него.

**Цель** — Подключить три маршрута к существующему Express и проверить их независимо от React.

**Отправная точка и файлы**

BACK-03. Создать `admin.routes.ts` и `admin.controller.ts`. Дополнить сервис, репозиторий, схемы и `src/app.ts`.

### Порядок работы

1. В `app.ts` до обработчика 404 установить на `/api/v1/admin` существующие `authNoStore`, `requireSameOrigin` и `cookieParser()`. Для login добавить независимый лимит 20 запросов за 15 минут на IP, `requireJson` и `express.json({ limit: '16kb' })`. Не требовать JSON для logout без тела.
2. В контроллере login использовать существующую строгую `loginSchema` с email и паролем. Отклонять лишние поля, включая role. Ошибки Zod преобразовать в `AuthError(422, ...)` с безопасными сообщениями.
3. Сервис находит только `admin_accounts`. Как в `auth.service.ts`, для неизвестного email выполнять проверку фиктивного хеша. При ошибке вернуть одинаковый INVALID_CREDENTIALS. Не включать в DTO результат SQL целиком.
4. После фиксации сессии установить cookie и вернуть `{ admin }`. На me взять DTO из `res.locals.admin`. На logout отозвать сессию по хешу, удалить cookie, завершить ответ 204. Отсутствующий или уже отозванный токен не мешает выходу. При ошибке БД не сообщать ложный успех.

```ts
adminRouter.post('/auth/login', login)
adminRouter.get('/auth/me', requireAdmin, me)
adminRouter.post('/auth/logout', logout)
```

```mermaid
sequenceDiagram
  participant UI as React
  participant API as Express
  participant DB as PostgreSQL
  UI->>API: POST login
  API->>DB: Найти аккаунт
  API->>API: Проверить Argon2id
  API->>DB: Записать хеш сессии
  API-->>UI: 200 + Set-Cookie
  UI->>API: GET me с cookie
  API->>DB: Проверить оба срока
  API-->>UI: 200 с admin либо 401
```

В тестах передавать Origin равный APP_ORIGIN. Запрос без Origin на POST по текущей политике получает 403.

### Ручная проверка в одном браузере

Использовать тестовые аккаунты, созданные служебной командой. Из Vite открыть `http://localhost:5173/api/docs/`, когда маршруты добавлены в Swagger. До BACK-08 выполнять тот же сценарий HTTP-клиентом с поддержкой cookies и заголовком Origin, равным APP_ORIGIN. Имена cookie можно проверять без копирования значений.

| Шаг | Запрос | Проверка |
|---|---|---|
| 1 | GET /api/v1/admin/auth/me | 401 без cookie, даже когда психолог вошёл |
| 2 | POST /api/v1/admin/auth/login | 200, role ADMIN, pf_admin_session, Cache-Control no-store |
| 3 | GET /api/v1/admin/auth/me | ID тот же, last_activity_at не изменился |
| 4 | POST /api/v1/admin/auth/logout | 204 без тела. Cookie удалена с тем же Path |
| 5 | Повторить logout, затем me | 204, затем 401 |
| 6 | GET /api/v1/auth/me | Если психолог был авторизован, его сессия продолжает работать |

### Почему может не получиться вход

- 403 до контроллера — сверить протокол, имя хоста и порт Origin. localhost и 127.0.0.1 относятся к разным origin.
- 415 при входе — проверить Content-Type. При выходе без тела этот заголовок не требуется.
- 200 при входе и сразу 401 на me — проверить Path, атрибут Secure в локальном окружении, наличие cookie в следующем запросе и часы сервера.
- При ошибке выдачи сессии проверить, что сервер не отправил Set-Cookie. Детали SQL не должны попасть в ответ.

До передачи фронтенду сравнить ответ login и me по ключам. Контракт ожидает корневое поле admin. Существующий декодер психолога ожидает user и не подходит.

### Проверка готовности

- [ ] Пройти login → me → logout → me, ожидать 200, 200, 204, 401.
- [ ] Проверить неверный пароль, неизвестный email, подмену role, чужой Origin, неверный Content-Type и ограничение запросов.
- [ ] Проверить Set-Cookie и отсутствие токена в JSON. Обычный /auth/me работает после административного выхода.

Вариант названия для самостоятельного коммита — `Expose admin authentication routes`. Следующий шаг — BACK-05.
