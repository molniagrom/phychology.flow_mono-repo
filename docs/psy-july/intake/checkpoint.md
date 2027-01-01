# Первичная анкета · проверенный checkpoint #25–26

Исходный dev 99710eb, [требования](requirements.md), [архитектура](architecture.md), [UI](ui.md). Отдельная первичная форма из фиолетового блока p1 psy-july.pdf: восемь вопросов, пять независимых целых процентов 0–100, ноль не пустой ответ, Q4/Q5 одновременно N/A при отсутствии встреч, Q8 три самостоятельных библейских принципа, без подсчёта или интерпретации. Q7 не переименовывает кабинет. Предложение после успешного подключения к своей карточке, можно отложить и вернуться; тесты не блокируются и не назначаются автоматически. Не жёлтый блок, не T‑0 и не прохождение серии.

Backend отдельный intake routes/service/repository/schemas: exact scoped GET/PATCH client membership and POST submit, GET owned psychologist card. SchemaVersion1, position1–8, revision CAS и безопасный exact replay, strict field limits, explicit submit; приватный draft, immutable submitted snapshot, owner до отправки лишь status (answers:null), после полный read-only. Раздельная сессионная авторизация/expected actor, same-transaction lock guard, no-store/no-referrer, 16KiB JSON, 120 req/min router; INTAKE_CONFLICT409 / INTAKE_INCOMPLETE422, не смешивать membership. Additive #25 1797682128569_create-client-intakes.mjs и #26 1797682128570_guard-intake-submission-snapshot.mjs. Последняя усиливает независимую проверку снапшота отправки. Применены в isolated test DB, ordinary local dev всё ещё ledger24 до отдельного согласия. Реальные данные нет, production/main/push нет.

## Выполненная проверка

- Backend 158/158, обе TS проверки и build exit0; AppSec approved #25/#26 и отдельный безопасный LAN launcher. FE131/131, ESLint/TS/Vite build green.
- Design: 12/12 responsive matrix 320/360/1440 × RU/EN × light/dark, 504 проверенных controls ≥44px.
- Независимый reviewer: actual browser → API → PostgreSQL APPROVED, test ledger26; invite/register, defer/reopen, draft 0, logout/login, paired N/A, explicit submit + exact retry/read-only, second membership untouched, foreign access denied, T0 unchanged. Ширины 320/360/1440. Все 44 table counts восстановлены (43 scoped zero, audit71 сохранён).
- Это синтетическая интеграция, не физический Android и не доказательство готовности к реальным клиентам. [Физический телефон](phone-test.md) — отдельная временная HTTPS preview после эксклюзивного окна/безопасного подключения; реальное устройство пока не проверено. Не заявлять успешный LAN до ручного подтверждения.

Дальнейшие действия: отдельное согласие на ordinary dev migration #25/#26; реальные клинические данные и production до governance gate запрещены.
