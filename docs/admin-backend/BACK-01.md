# BACK-01 · Миграции PostgreSQL

[Все этапы](../admin-backend-plan.md) · [Контракт API](../admin-backend-plan.md#контракт-первой-версии) · Далее [BACK-02](BACK-02.md)

**✅ Выполнено** · Рабочий каталог — [phychology.flow_back](../../phychology.flow_back/). Команды и пути приведены относительно него.

**Цель** — Создать независимое хранилище администраторов и событий. В `users` есть CHECK только для PSYCHOLOGIST. Оставляем его и `auth_sessions` без изменений.

**Отправная точка и файлы**

Текущая миграция `1780000000000_init-auth.mjs`. Создать в `migrations/` три новых файла с возрастающими метками времени и суффиксами `create-admin-accounts.mjs`, `create-admin-sessions.mjs`, `create-audit-logs.mjs`.

### Порядок работы

1. До запуска проверить, что `.env.test` указывает на локальную `phychology_flow_test` с ролью `flow_test_app`. Не печатать URL с паролем. Проверка в существующем тесте выполняется уже после миграции, поэтому проверить окружение заранее.
2. В каждом файле использовать `export const up = pgm => pgm.sql(...)` по образцу существующей миграции. Разнести следующие блоки по трём файлам. UUID генерирует приложение через `randomUUID()`.
3. Для `down` сохранить принятую политику проекта о ручном пересмотре разрушительного отката. Ошибку в применённой схеме исправлять следующей миграцией.

```sql
CREATE TABLE admin_accounts (
  id uuid PRIMARY KEY,
  email_normalized text NOT NULL UNIQUE,
  display_name text NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 100),
  password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE admin_sessions (
  id uuid PRIMARY KEY,
  admin_id uuid NOT NULL REFERENCES admin_accounts(id),
  token_hash text NOT NULL UNIQUE CHECK (char_length(token_hash) = 64),
  created_at timestamptz NOT NULL DEFAULT now(),
  last_activity_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL CHECK (expires_at > created_at),
  revoked_at timestamptz
);
CREATE INDEX admin_sessions_admin_idx ON admin_sessions(admin_id);

CREATE TABLE audit_logs (
  id uuid PRIMARY KEY,
  actor_id uuid,
  actor_type text NOT NULL CHECK (actor_type IN ('ADMIN','PSYCHOLOGIST','GUEST','SYSTEM')),
  action text NOT NULL,
  resource_type text,
  resource_id uuid,
  outcome text NOT NULL CHECK (outcome IN ('SUCCESS','FAILURE','DENIED')),
  error_code text,
  http_status integer CHECK (http_status BETWEEN 100 AND 599),
  request_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_time_idx ON audit_logs(created_at DESC, id DESC);
CREATE INDEX audit_actor_idx ON audit_logs(actor_type, actor_id, created_at DESC);
CREATE INDEX audit_action_idx ON audit_logs(action, created_at DESC);
CREATE INDEX audit_request_idx ON audit_logs(request_id);
```

```mermaid
erDiagram
    ADMIN_ACCOUNTS ||--o{ ADMIN_SESSIONS : owns
    USERS ||--o{ AUTH_SESSIONS : owns
    AUDIT_LOGS {
        uuid actor_id
        text actor_type
        uuid request_id
    }
```

У журнала несколько типов исполнителей. Пара `actor_type` и `actor_id` показывает, в какой таблице искать автора. Внешний ключ только на пользователей исключил бы администраторов. Историю событий сохраняем даже при последующем удалении субъекта.

### Что уже применено

Исходные файлы можно открыть прямо из плана.

| Миграция | Какую ошибку предотвращает |
|---|---|
| [admin_accounts](../../phychology.flow_back/migrations/1797682128546_create-admin-accounts.mjs) | Два аккаунта с одинаковым нормализованным email |
| [admin_sessions](../../phychology.flow_back/migrations/1797682128547_create-admin-sessions.mjs) | Сессия с несуществующим владельцем |
| [audit_logs](../../phychology.flow_back/migrations/1797682128548_create-audit-logs.mjs) | Неизвестный тип исполнителя, результат или недопустимый HTTP-статус |

### Как повторить проверку без изменения данных

В DBeaver выбери нужную локальную базу и выполни запросы. Проверь имя базы и роль, затем сверь историю миграций и пять дополнительных индексов. Индексы первичных ключей и UNIQUE создаются отдельно самим PostgreSQL.

```sql
SELECT current_database(), current_user;
SELECT name, run_on FROM pgmigrations ORDER BY id;
SELECT tablename, indexname FROM pg_indexes
WHERE schemaname = 'public'
  AND tablename IN ('admin_accounts', 'admin_sessions', 'audit_logs')
ORDER BY tablename, indexname;
```

Если миграция есть в истории, а таблицы нет, сначала проверь подключение и схему. Не удаляй строку из pgmigrations для повторного запуска. Сначала установи причину расхождения, затем подготовь исправляющую миграцию.

**Граница этапа.** Пустые таблицы после применения — ожидаемый результат. CHECK длины хеша проверяет только длину. Генерация токена и проверка срока сессии появятся в BACK-03. Лимит двух аккаунтов обеспечит команда BACK-02.

### Проверка готовности

- [x] Запустить `npm run migrate:test` дважды. Второй запуск не создаёт таблицы повторно.
- [x] В тестовой БД проверить уникальность email, запрет сессии без администратора и наличие индексов.
- [x] Прогнать текущий `npm test`. Только после успешной проверки применить `npm run migrate` к локальной development-БД.

**19.12.2026 · BACK-01 выполнен**. [Коммит d050e56](https://github.com/molniagrom/phychology.flow_mono-repo/commit/d050e56f2850d549e1f032b2bfca6465a9450ab5) — Add admin account, session and audit tables.

В тестовой БД повторный запуск вернул `No migrations to run!`. Отдельная проверка в транзакции подтвердила наличие пяти индексов, допустимость гостевого события и отказ для дубликатов email и хеша токена, неизвестного администратора, короткого хеша и HTTP-статуса 600. Тестовые записи отменены через ROLLBACK. На Node.js 24 прошли все 16 существующих тестов. В локальной БД разработки до и после миграций было 2 психолога и 9 записей сессий. Новые таблицы в обеих БД пусты. Следующий шаг — BACK-02.
