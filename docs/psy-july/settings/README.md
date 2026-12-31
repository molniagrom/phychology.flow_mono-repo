# Golden Orbit — настройки кабинета психолога

> Статус: P0-A минимальная страница реализована и проверена; P0-B ручная и минутная блокировка реализована и проверена на isolated test DB. Immediate не реализован. Пожелание Юлии по identity (псевдоним, отдельный логин и код, без раскрытия клиентам) от 31.12 зафиксировано; проектирование перехода и реализация ещё не начаты. Исходная точка: dev `0ca1d97`, планировочный checkpoint `6257c53`, исходная локальная БД — миграция №18; после отдельного разрешения P0-B обычная dev на №20 (см. rollout ниже).

## Зачем

Настройки входят в существующий защищённый кабинет психолога, используют его текущую сессию, оболочку, навигацию, светлую/тёмную темы и RU/EN. Не создаём отдельное приложение. Настройки влияют на аккаунт и рабочее пространство психолога, а не на аккаунты, ответы, истории и клинические правила его клиентов.

## Документы

| Файл | Назначение |
| --- | --- |
| [requirements.md](./requirements.md) | Продуктовый объём, подтверждённые и предлагаемые требования, открытые решения |
| [ui.md](./ui.md) | Структура страницы, экраны, поля, адаптив и состояния |
| [frontend.md](./frontend.md) | Маршруты, FSD, UI / model / DAL и управление состоянием |
| [backend.md](./backend.md) | Предлагаемые REST-контракты, бизнес-правила и PostgreSQL |
| [security.md](./security.md) | Модель угроз, блокировка и повторное подтверждение доступа |
| [acceptance.md](./acceptance.md) | Проверяемые критерии и сценарии независимого ревью |

Источник: [исходный продуктовый план](../README.md), [экраны](../screens.md), [архитектура](../architecture.md), [границы слоёв](../layer-boundaries.md), [открытые вопросы](../open-questions.md). Общая дорожная карта описывает последовательность проектирования, MVP, проверки и пилота; конкретные правила настроек берём из документов Golden Orbit и решений владельца.

## Предлагаемый порядок реализации — только после согласования

1. **P0 каркас и профиль:** после согласования контракта защищённый маршрут настроек, минимальный read-only account блок: роль и явно выбранный псевдоним, иначе нейтральное «Психолог» без отображения текущего имени/email; действующие локальная тема и язык URL. Текущая auth модель сохраняется до отдельного решения. Не имитируем сохранение и не активируем lock controls раньше server guard.
2. **P0 серверное ядро безопасности:** proposed account auto-lock preference/per-session lock, общий auth guard, idle/lock и neutral challenge bootstrap/reauth. По умолчанию OFF; Сразу/1/3/5/10/15. Политика нескольких устройств, вкладок и offline lease ещё на согласовании.
3. **P0 интерфейс безопасности и проверка:** ручная/автоблокировка, нейтральный экран, очищение private state/late responses, проверка прямых API и возобновление только fresh permission. Polling не activity; offline Immediate локально закрывает экран, не обещает server lock до доставленного запроса. Политика dirty form в двух вкладках требует явного согласования, без скрытого autosubmit.
4. **P1 предпочтения и действия аккаунта:** только после рабочего P0 и отдельных решений — серверная синхронизация theme/lang и optional timezone (не меняет существующие расписания), редактирование профиля, подтверждённые пользователем операции (например, смена пароля с проверкой текущего пароля; управление сессиями). Более рискованные смена email, удаление аккаунта, экспорт данных и 2FA требуют отдельного проектирования/решения, не включаются автоматически.
5. **Проверка целиком:** типы, unit/integration, реальный браузер → API → изолированная PostgreSQL, обе роли/чужие запросы, мобильный адаптив, RU/EN и обе темы, AppSec и независимое адверсиальное ревью. Фиксировать результаты локальными коммитами dev. Миграцию обычной локальной БД — только по отдельному разрешению Алины.

Порядок может быть уточнён после согласования требований; безопасность блокировки нельзя объявлять реализованной до серверной проверки. Клинические решения, уведомления и реальный пилот остаются отдельно.

## На рассмотрении

- Юлия предпочла публичный псевдоним для клиентов и случайный unique login + password + recovery code без обязательного имени/email. Отдельно согласовать алгоритм регистрации, recovery, legacy transition и администраторскую видимость; действующие email-аккаунты пока не менять. См. [решения 31.12](../psychologist-decisions-2026-12-31.md). Какие поля редактировать и нужен ли аватар?
- Тема уже локальная, язык URL; нужна ли предлагаемая синхронизация между устройствами и optional timezone для новых форм без ретроактивных изменений?
- Область auto-lock preference, scope других вкладок/устройств и dirty form, точный challenge TTL/rotation/full-login fallback, server lease при offline Immediate. Технический neutral bootstrap ниже — предложение, не решение Алины.
- Какие операции аккаунта входят в первую версию. Отдельно согласовать юридические и организационные требования к хранению, экспорту, удалению и реальной эксплуатации.

**Ничего из этого файла не запускает разработку или миграцию автоматически.**

## Точка продолжения на завтра — 30.12.2026, 23:31 (Кишинёв)

Работа приостановлена по просьбе Алины. Все семь MD-файлов подготовлены как черновик; не начинать реализацию без нового указания. Приложение и БД не менялись. Уточнение после независимого ревью: на холодной загрузке заблокированного кабинета нельзя требовать сохранённый actor UUID, потому что приватное состояние уже очищено. Согласованный командой **предлагаемый** нейтральный bootstrap (не продуктовая реализация):

- GET lock-state — строгая проверка текущей psychologist cookie, нейтральный ответ no-store, без UUID/имени/email/карточек. При LOCKED возвращается короткоживущий непрозрачный challenge, связанный с точной сессией и поколением блокировки; GET не изменяет БД. Пример реализации — purpose-bound HMAC с выделенным серверным ключом, срок и механизм согласовать до разработки, не раскрывать внутренние ID. Отклонять чужой Origin/кросс-сайт, не разрешать произвольный credentialed CORS.
- POST unlock — challenge + текущий пароль, точный Origin, ограничение попыток, проверка той же cookie/поколения и актуальной версии пароля после KDF, атомарная ротация старой сессии. Challenge не заменяет аутентификацию. Поздний запрос старой вкладки не должен очистить новую cookie. Абсолютный TTL не продлевается.
- Challenge и пароль только в памяти; после успеха свежий /auth/me и новая проверка доступа к текущей карточке. Если challenge отсутствует/истёк/не совпадает — обычный вход, без восстановления actor из storage. Другие защищённые маршруты сохраняют expected actor и серверную проверку.

**До реализации (продолжено только согласование MD):** requirements.md синхронизирован с neutral bootstrap; остальные контракты backend.md, frontend.md, security.md, ui.md и acceptance.md проверяются по этому предложению. Проверить отсутствие старого password-only unlock и expected actor для холодного lock-state. Текущий предлагаемый P0: shell/privacy-minimized read-only профиль (псевдоним только после явного выбора, иначе нейтральная роль) и текущие локальные тема/язык, server guards/lock/neutral reauth, затем UI+проверка; опциональная серверная синхронизация предпочтений и credential операции позже. Две вкладки общей сессии не должны раскрывать старую dirty form/late responses; политика предупреждения и несохранённого ввода открыта. Администратор и клиент — отдельные сессии, не меняются. Повторное независимое ревью плана. Остаются открыты точные UX отключения/смены режима, server lease для immediate при потере сети, изменение профиля/email, серверная синхронизация theme/lang/timezone и scope управления сессиями. Код/миграции только после нового указания и отдельного разрешения на применение migration к dev.

## Новое предложение: псевдоним психолога

Алина предложила снизить риск идентификации психолога при утечке. [Требования §8](./requirements.md#8-сквозное-решение-об-идентификации-психолога--предложение-к-обсуждению) описывают развилку: оставить email как credential и минимизировать UI либо перейти к выбранному публичному псевдониму + независимому случайному unique login, паролю и high-entropy hashed recovery code. Второй вариант сильнее минимизирует идентифицирующие поля; client identity pattern применим только с изолированной ролью психолога. Дополнительная юридическая/профессиональная верификация — отдельно и лишь при доказанной необходимости.

Не считать существующий displayName псевдонимом, не выводить имя/email в предлагаемом P0 Settings и locked screen; до явного alias нейтральное «Психолог». Настройки, регистрация/вход/recovery, политика legacy данных/backup/retention и возможная миграция требуют отдельного решения Алины. Существующие аккаунты, данные и auth остаются прежними; никакой автоматической замены/удаления. Псевдонимизация не гарантирует анонимность. План блокировки сохраняется, пароль/challenge проверяются в текущем или будущем утверждённом psychologist auth, без изменения клиентской и административной роли. Только документация.

## P0-A · Минимальные настройки — реализовано и проверено

Исходный planning checkpoint `8eab847`. Алина утвердила только минимальную страницу: защищённый `/psychologist/dashboard/settings` в существующем кабинете, нейтральный account/role, действующие тема и язык, существующий выход. Общая шапка/меню и приветствие психолога не показывают legacy имя/email, не выдают displayName за псевдоним. Сама `/auth/me` ещё возвращает прежние имя/email согласно действующему auth; UI-минимизация **не** означает удаление ПД из API, БД, логов или анонимность. Регистрация/вход/псевдоним/recovery и data-retention остаются на согласовании с психологом/Алиной. Никакой имитации управления профилем, блокировки или password/email changes. Новых backend contracts, зависимостей и миграции нет; DB обычная и production без изменений.

### Фактические проверки P0-A

- Frontend ESLint, typecheck, production build и 110/110 тестов; AppSec approved и 3/3 targeted tests.
- Design Chromium mock: 12 комбинаций 320/360/1440px × RU/EN × light/dark, 36 geometry checks, logout503/explicit retry. Mock отдельно от реального API/PG.
- Actual browser → existing real API/isolated test PostgreSQL: 12 комбинаций, delayed `/me` после смены synthetic actor cookie A→B и reload, neutral DOM, actual logout204/back denied; отдельные действующие admin/client sessions остались 200, direct role denial, никаких fake controls. Точный focus event trigger не подтверждён этим E2E; подтверждён именно reload. Synthetic account/domain counters ноль после cleanup; baseline test audit68 сохранён, плюс три неподтверждённых audit ID от тестового прогона (итого71, последний прогон восстановил этот count), без широкого удаления audit. Собственные test servers остановлены. Не production commit и не доказательство полной identity confidentiality.

### Историческое предложение перед P0-B

На момент P0-A ручная/автоблокировка ещё не были реализованы. Уже исходный план задаёт OFF default, Immediate/1/3/5/10/15, neutral screen и серверную проверку. Предложения, **ещё не утверждённые пользователем**: account-level auto-lock preference + per-session lock state; ручная блокировка dirty form предупреждает о несохранённых данных, timed lock не откладывается ради формы и очищает несохранённый чувствительный ввод (восстановление только server-saved draft после fresh permissions, без скрытого autosubmit). Для Immediate offline локальное скрытие не доказывает server lock: требуются fail-closed возврат, подтверждённый lock/unlock и решение о допустимой server lease, если необходим строгий удалённый запрет. Neutral cookie-auth lock-state/challenge и rotation из плана остаются proposed contract. Сроки, два таба/другие устройства, scope и UX reauth требуют утверждения до реализации. Псевдонимная auth migration не входит в этот шаг без отдельного решения. No migration/DB write/code change from this documentation.
## P0-B · Ручная и минутная блокировка — фактический slice

Алина разрешила реализацию: ручная блокировка предупреждает о несохранённом вводе; автоматическая скрывает немедленно, без скрытого сохранения/отправки; offline экран закрыт до свежего подтверждения доступа. Аккаунтная preference и per-session state, одинаковая cookie в двух вкладках. Работают OFF (manual lock всегда), MIN_1/3/5/10/15. **Immediate НЕ реализован и не активируется**: потеря сети/закрытие браузера не гарантируют доставку server lock, отдельная lease-политика требует решения. Никакого изменения legacy регистрации, email/displayName/password credential модели или псевдонима; это HOLD до ответа психолога/Алины.

### Реальный контракт

- `GET/PATCH /api/v1/psychologist/settings` — {autoLockMode,revision}; PATCH strict {expectedRevision,autoLockMode}, реальная unlocked psychologist session и expected actor, no PII. CAS; смена policy материализует прежние истёкшие idle states перед изменением; OFF/увеличение срока не снимает наступивший lock. Activity текущего явного изменения не продлевает другие сессии.
- `GET /api/v1/auth/lock-state` — neutral read-only, optional X-Expected-Psychologist-Id (если указан, exact actor, mismatch409), без него работает cold reload locked cookie без сохранённого actor. Строгие **шесть** полей {state,mode,serverNow,lockedAt,idleDeadline,lockChallenge}. UNLOCKED: lockedAt/lockChallenge null, deadline null при OFF; LOCKED: idleDeadline null, challenge opaque, lockedAt может null для effective idle. DB serverNow и deadline; no-store/no-referrer, cross-site/Origin guard, не меняет БД, lock generation или last_activity. Никакого real user ID, email/name, клиентских данных или секретов.
- `POST /auth/lock` и `/auth/activity` strict UTF-8 {}, expected actor; manual lock идемпотентен, OFF не исключение. Activity только deliberate user interaction и пока unlocked до deadline, иначе 423 SESSION_LOCKED. GET /me/dashboard/status, фоновый polling и обычные reads не touch idle. Обе операции возвращают state DTO. Все защищённые business APIs и транзакционные guards — server-effective lock 423 без приватного DTO; admin/client отдельны.
- `POST /auth/unlock` strict {lockChallenge,password}, exact current cookie+generation+Origin, password verification вне lock с повторной проверкой credential hash/expiry/generation под transaction lock; success 200 unlocked state + rotated pf_session cookie с прежним absolute expiresAt. Effective idle generation bound last_activity+policy revision, manual UUID generation; purpose-bound HMAC challenge TTL 120s, canonical expiry+MAC, без real IDs в wire. Production требует `PSYCH_LOCK_CHALLENGE_KEY` ровно 64 hex; dev/test при отсутствии использует process-local random key, рестарт делает old challenge непригодным. Challenge/password не хранить/логировать; stale/invalid generic409 LOCK_CHALLENGE_INVALID, fallback полноценный вход/no auto retry. Neutral bootstrap не авторизация. После unlock fresh /me и scope перед reveal. UI показывает generic role и свежие данные, не восстанавливает sensitive unsaved inputs из storage.
- Logout204 разрешён locked; новое семейство сессий связывает exact initial login + unlock successors. Logout даже старой rotated cookie отзывает всё то же семейство транзакционно, independent new login и admin/client не затрагивает. Psychologist logout **не** отправляет clear-cookie (revoked cookie инертна до замещения/expiry); stale/failure responses также не очищают новую cookie. Delayed successful unlock Set-Cookie после logout не оживляет отозванную family; абсолютная гарантия браузерного порядка Set-Cookie при независимых конкурентных входах невозможна, возврат требует fresh authoritative check. Server family root lock, lock ordering and transaction recheck уменьшают race; уже выданные до lock ответы не отозвать, FE отбрасывает stale result.

### Миграции и rollout

- №19 `1797682128563_create-psychologist-session-lock.mjs` — account settings и per-session lock/idle state, нейтральный OFF backfill.
- №20 `1797682128564_create-psychologist-session-family.mjs` — additive session family lineage, backfill family=id, stable root/self-FK и immutable exact owner/absolute TTL guards. Нужна для logout/rotation races; №19 не переписывалась.
- Обе миграции сначала были применены только к изолированной `phychology_flow_test`, ledger20. Затем Алина отдельно разрешила обычную dev migration: см. подтверждённый rollout ниже. Обновлённый backend требует обе миграции на старте; production не менялась. Никакой автоматической migration/down/deploy. Для production отдельно provision challenge key и review реальных deployment/rate limits. P0-B не разрешает real-data pilot.

### Фактические проверки P0-B

- Frontend 114/114, ESLint/build. AppSec после family fix approved, targeted4/4. Backend focused24/24 + new real integration; итоговый полный набор 152/152 (0 failed/skipped), обе TS проверки exit0. Guarded test DB ledger20: 36 scoped zero, audit71 неизменён.
- Actual Chromium → real API → test PostgreSQL PASS: ledger20, manual OFF две вкладки и cold reload; 12 direct GET + activity423, neutral шесть полей, incorrect password очищает ввод, success rotate при том же absolute expiresAt, foreign/expired-form/stale challenge без clear-cookie; persisted MIN_1. Status/me/dashboard GET не продлевают last_activity; synthetic DB aging -2m (не ожидание wall-clock) блокирует обе вкладки, real unlock. Undelivered POST lock abort network — concealed даже Check Again, затем реальный server lock и signout, old cookie401; admin/client200. Реальная browser конкурентная logout race и exact BroadcastChannel timing отдельно не воспроизводились; есть backend integration concurrency и design mock для UI. Ledger20, 37 таблиц baseline restored: 36 scoped zero и audit71 сохранён; собственные test servers остановлены. Изолированный harness, не production commit.
- Design Chromium mock 12/12 комбинаций, 192 control checks, offline, delayed BroadcastChannel, 409 retry. Mock отдельно от actual E2E/PG; не полный WCAG audit.
### Подтверждённый local dev rollout P0-B

После полного review и отдельного разрешения Алины на clean dev `197190c` две миграции применены последовательно к `phychology_flow_dev`, точное loopback:5432 соединение с ролью `flow_app` подтверждено. Ledger 18 → 19 → 20. Все 36 прежних таблиц и их индивидуальные счётчики сохранены (133 строки суммарно). Новая psychologist_settings — 3 строки, OFF/revision1; итог 37 таблиц, 136 строк суммарно. Для 12 существующих auth_sessions backfill last_activity_at=created_at, lock fields null, family_id=id; FK и trigger проверены. Нет изменения legacy email/name/password или реальных правил идентификации. Собственный runtime не перезапускался, GitHub/push/deploy не выполнялись. Production не затронута. Immediate остаётся выключенным/недоступным до отдельной lease-политики; псевдонимная авторизация и recovery — HOLD до решения психолога/Алины.