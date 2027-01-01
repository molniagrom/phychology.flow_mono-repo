# Первичная анкета · архитектура и тестовый контракт

Согласованный MVP: отдельный unscored intake lifecycle, переиспользовать проверенные primitives auth/session/transaction/CAS, но не сам assignment/attempt lifecycle. Причина: анкета предлагается по membership после связи, не требует назначенного шаблона или серии и не считается прохождением теста. Источник и UX — [requirements](requirements.md). Миграция additive, пока только изолированная test DB; обычная dev migration требует отдельного согласия, без main/push/deploy.

## API

Client: GET, PATCH /api/v1/client/memberships/:membershipId/intake; POST /api/v1/client/memberships/:membershipId/intake/submit. GET/PATCH/submit возвращают {schemaVersion:1,status:NOT_STARTED|DRAFT|SUBMITTED,revision,position,answers,submittedAt}. NOT_STARTED — revision0, отсутствие записи; позиция 1–8. PATCH strict {schemaVersion:1,expectedRevision,position,answers}; владение membership из client cookie + expected actor, не body. Первый PATCH при revision0 создаёт DRAFT, дальнейшие изменения CAS; повтор того же снапшота безопасен, stale changed409. POST submit strict {schemaVersion:1,expectedRevision}; validate полноту, immutable terminal update и server submittedAt, exact successful retry200, changed/stale409. UI сохраняет draft до отправки, явная проверка/подтверждение, конфликт не перезаписывает чужую ревизию. Отложить — уход с экрана, не отдельное persisted состояние и не обязательный gate.

answers strict {q1:string|null,q2:number|null,q3:number|null,q4:number|'NOT_APPLICABLE'|null,q5:number|'NOT_APPLICABLE'|null,q6:number|null,q7:string|null,q8:[string|null,string|null,string|null]}. 0..100 integer, до500 chars каждый строковый ответ, три значения Q8; null незаполнено, Q4/Q5 N/A одновременно только при явном выборе отсутствия консультаций. Не вычислять проценты, не оценивать содержание. Не менять pseudonym.

Psych: GET /api/v1/psychologist/client-cards/:cardId/intake, exact linked owned card and psychologist session, expected header, same-transaction lock guard. Ответ {schemaVersion:1,status:NOT_STARTED|DRAFT|SUBMITTED,submittedAt,answers}; answers строго null пока не SUBMITTED, никакой позиции/revision/частичных данных. Только после отправки полный payload. Никакого admin endpoint.

Общий guard: no-store/no-referrer, strict JSON max16KiB, exact Origin unsafe requests, срок/роль session, expected actor, scope404, stale CAS/closed409, invalid/incomplete422, psych locked423; no raw values in logs/audit/URL (только нейтральные lifecycle facts при необходимости). FE хранит приватные данные только ephemeral model, abort/clear при смене actor/card/logout/BFCache, до подтверждения актуальной сессии не отображать.

## Persistence и слои

Одна отдельная row на точную membership/card со schemaVersion1, DB uniqueness и membership/card composite scope; immutable ownership/version and submitted answers; draft revision, position, answer snapshot, timestamps DB. Session authorization и row lock в одной транзакции; CAS+submit serialization, повтор no new row/no duplicate. Не создавать clinical assessment, assignment, result или series. Не менять старые модели/данные. Exact table/migration naming и actual constraints сверить при реализации; не считать схему применённой до проверок.

Backend route → service → repository/pg. Frontend UI → feature model (forms/save/retry/auth boundaries) → entity API/schema. Потребитель анкеты и ведущий психолог читают разные DTO; owner draft payload не извлекается без необходимости. Интеграция в существующий client/psychologist workspace, не отдельное приложение.

## Acceptance

1. Точное связывание real auth membership; две карточки одного клиента независимы; чужие клиент/психолог, admin, неверный expected actor, заблокированная psych session deny.
2. Не начата, defer/reopen, draft save/reload/position; 0 против null, оба N/A, missing required/3 principles reject; concurrent saves/submit CAS, loss response retry, immutable post-submit. Psych GET до submit без ответов/позиции, затем own submitted; UI скрывает прежний actor после recheck. Ни одного нового назначения/clinical result/progress.
3. Backend TypeScript + isolated real PostgreSQL integration, frontend strict DTO/model tests + lint/build, independent AppSec/adversarial review. Реальный browser→API→test PG, synthetic fixtures/guarded cleanup, mobile 320/360/1440, RU/EN light/dark, keyboard, read/write race. LAN только контролируемая локальная synthetic verification, не публичное размещение.
4. Проверенные результаты и ограничения записать в checkpoint по факту; ordinary dev migration отдельно согласовать. Не утверждать real-client readiness или клиническую проверку.

Статус: контракт согласован, реализация начата; проверки ещё не выполнены.
