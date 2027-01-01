# Пауза разработки — 01.01.2027

Сохранённая точка паузы по просьбе Алины; по её последующему запросу обе текущие разработки возобновлены только для завершения проверки. Третий поток остаётся закрыт. Локальная ветка dev, HEAD e875e8c, origin/dev отстаёт на три предыдущих коммита; все текущие изменения сохранены в файлах рабочего дерева, не закоммичены, push не выполнен. main не тронута.

## Поток 1: библиотека тестов
- Ручной встроенный конструктор обеих ролей сохранён. #27 общий каталог внешних тестов, личные сохранённые ссылки психолога (без копии, встроенные и внешние), назначение конкретной версии клиенту, архитектура UI/model/DAL и route/service/repo, безопасная блокировка/архив без стирания истории.
- Реальный Chromium→Vite→Express→изолированный PG: внешний каталог/личная библиотека/назначение/блокировка клиента и старый результат 0.00 прошли. При финальной проверке «Из моих тестов» для встроенного источника обнаружен backend nested publishedAt в PostgreSQL offset, несовместимый со строгим FE. Последний атомарный фикс saved-test.service.ts нормализует ISO UTC; добавлен actual mixed regression в external-catalog.integration.test.ts, до фикса fail, после 1/1 pass. Финальный реальный Chromium→Vite→Express→disposable PG29: смешанная сохранённая библиотека, канонический UTC и выбор точной встроенной версии, явный FULL, один POST201, собственный клиент получил назначенную версию и вопросы. 320/1440, внешних запросов и ошибок страницы нет; временная схема и процессы очищены.
- #29 импорт текстового PDF для ADMIN GLOBAL (copyAllowed false) и PSY PERSONAL, pdfjs-dist 6.5.438 явно разрешён Алиной. Локальный browser worker; raw PDF не отправляется; ручная проверка, строгое подтверждение, UNSCORED пока не проверены ключи, durable receipt от повторов. Actual E2E обеих ролей на всех 29 миграциях, replay после публикации и удаления, две receipts, no external requests; все временные схемы/процессы закрыты. OCR сканов и авто-fetch метаданных/чужих обложек НЕ реализовывались, отдельные решения.
- Декомпозиция: external-test-catalog backend routes/service/repo/saved, отдельные PDF reviewed-import service/repo, FE каталог отдельный entity/feature, importer parser/worker/model/DAL/UI. Общий TemplateWorkspace 357→71 строк, useTemplateWorkspace, отдельные TemplateCard/ExternalLinkForm/DeleteDraftConfirmation.
## Поток 2: удаление черновиков
- #28 durable monotonic revision floor, отдельный draft-deletion.service use-case, repository metadata-only CAS, обе роли, подтверждение, stale/ABA/retry/role isolation, опубликованные версии и назначения/результаты сохраняются.
- Actual PG/HTTP scoped 12/12, real browser deletion published retained, focused both-role 24 combos and 9 tests; adversarial/AppSec approved.
## Поток 3: обучение психолога
- Только план docs/psy-july/psychologist-onboarding-guide-plan.md, финальное ревью учтено, поток закрыт. Реализация не начата.
## Последняя проверка
- BE final 163/163 после ISO fix (138,5 с, без fail/cancel/skip), оба typecheck и build exit0.
- FE final 141/141, ESLint+TS/Vite build exit0, все агенты остановили свои временные процессы, disposable schemas removed; final actual builtin saved picker retest PASS; независимые AppSec/reviewer approved, design без блокеров (необязательная будущая полировка фокуса).
- Test DB ledger29: 51 app tables, 50 scoped zero, audit71 unchanged; temporary disposable schemas cleanup reported. На финальной тестовой проверке ordinary dev была на №26; последующее отдельное разрешение и rollout описаны ниже.
- Проверки (1–3) после возобновления завершены. Затем Алина отдельно разрешила #27/#28/#29 для обычной локальной dev БД; rollout завершён, см. ниже. Локальный commit только по её указанию; никакого push/deploy без разрешения.
- Render staging: separate synthetic DB HTTPS, planned discussion only; no deployment. Free postgres 30 days; never transfer patient or ordinary dev data.
- Detailed plans/checkpoints: admin-external-test-catalog-plan.md, admin-pdf-test-import-plan.md, test-draft-deletion-plan.md, test-library-extension-checkpoint.md, test-draft-deletion-checkpoint.md, psychologist-onboarding-guide-plan.md.

## Обычная локальная dev БД: применение завершено

По отдельному разрешению Алины #27 → #28 → #29 применены атомарно в указанном порядке к phychology_flow_dev (flow_app, loopback PostgreSQL 5432). Ledger 26→29, 44→51 таблица приложения; все 44 прежних количества строк сохранены (248 суммарно), семь новых таблиц пусты. Повторная независимая read-only проверка подтвердила ledger29, 51 таблицу, 248 строк суммарно, все семь новых пустые, обе новые колонки, 0 рассогласований revision floor и 0 ненулевых catalog version у прежних assignments. Backend проверил 10 включённых triggers, 15 FK и 24 CHECK валидированы. Перед изменением сделан локальный schema-only backup (158760 байт), только структура/без строк данных; это не резервная копия записей клиентов. Test и production БД этим rollout не менялись; никаких restart/commit/push/deploy.
