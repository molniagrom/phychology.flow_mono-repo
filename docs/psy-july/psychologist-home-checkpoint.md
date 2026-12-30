# Golden Orbit · Главная страница психолога на реальных данных

Рабочий technical checkpoint dev от 417f598; реализация и итоговые проверки завершены. Запрос Алины: убрать моки на главной, при отсутствии данных честное пустое состояние. Existing cabinet, дизайн сохранён; на момент этого этапа Tasks/Analytics оставались отдельно маркированными demo; следующий этап перевёл их на реальный API, см. [checkpoint](./psychologist-tabs-checkpoint.md).

## API и смысл метрик
GET /api/v1/psychologist/dashboard, строго без query, current psychologist cookie + X-Expected-Psychologist-Id, действующая session перепроверяется в transaction. Нет admin/client доступа; no-store/no-referrer, local 60 запросов/мин на owner; 401/409 session, 422 query, 429 rate. Read-only.

Одна PostgreSQL statement snapshot: owned cards, linked membership (consumed nonrevoked invite), assignments exact linked card/owner. metrics:
- linkedClients — число подключённых карточек, не диагноз/активность терапии.
- assignments — все назначения этих карточек включая более ранние, не «активные сегодня».
- completedPassages — submitted built-in attempts + фактические terminal manual assigned external result rows, без исторических/Excel, черновиков, пропусков/отмен, без процентного среднего.
- activeInvitations — latest generation unlinked owned card, не consumed/revoked, expires_at > statement_timestamp и failed_code_attempts <5; не количество всех ранее высланных.

clients и recentAssignments максимум 4 каждого по created_at DESC, ID DESC, counts по всему scope. clients {cardId,number,pseudonym,protocolTitle,stageTitle}; assignment {assignmentId,cardId,pseudonym,title,kind,mode,availability,completed,total,nextPlannedDate,linkOnly}. Enrichment only bounded recent assignments, existing series state from actual civil day/timezone and persisted occurrences. availability NOT_YET_OPEN/AVAILABLE_EARLY/AVAILABLE/PAUSED/COMPLETED/ENDED_WITH_MISSES, completed actual count; external configured 0/1 по наличию результата; legacy external link-only completed:null, отслеживание не реализовано, не притворяемся 0. Next actual planned date or null; список последние созданные, не «задания на сегодня». No raw answers, clinical scores, URL, notes, invite tokens, sessions, unsupported average.

## Frontend
Existing protected Dashboard, lazy home feature separate UI/model/DAL; Home no useTherapy demo fixture, fake avatar/metrics/session/search removed. Real navigation Clients/Tests/Protocols only for quick actions; Tasks/Analytics clearly demo tabs, no fake home action. Verified actor/session and fresh data before display, separate loading/error/empty; 0 только из успешного API; private data retire on identity/focus/BFCache lifecycle. UI not a separate app.

No migration/dependency, no normal dev/production data modifications, no main/push/deploy. User WebStorm server unchanged; tests own isolated test DB and distinct port.

## Проверки

- Backend: полный набор 150/150, focused16/16, обе TS проверки. Frontend104/104, ESLint/build, проверка чанков: seed data только в отдельном mockService chunk, не Home. Независимый AppSec6/6 одобрил.
- Actual Chromium → Vite → Express → local test PostgreSQL: owner metrics 1 linked / 5 assignments / 2 completed / 1 invite; latest4 actual future, draft0, configured external1, legacy null. Другой actor истинные 0/0/0/0; delayed и HTTP500 не показывают metrics, затем Refresh. Foreign linked/pending/assignment дают другому 1/1/0/2, owner unchanged, wrong actor409; cookie switch + focus очищают старые данные и загружают только нового actor. Home не запрашивает mock module/seed names; реальные маршруты Clients/Tests/Protocols, demo assignments lazy только в своём разделе. Page ошибок нет, 35 scoped counts очищены до нуля, собственный Vite остановлен. Isolated harness; не production commit.
- Финальная Chromium mock design matrix PASS: 12 комбинаций, 48 geometry checks; loading/error/zero различимы, retry, populated 6/9/7/2, bounded recent4 и длинные имена с переносом, link-only null, paused/ended/completed и actual next date, keyboard и реальные навигационные ссылки. Home без demo module/name/photo/storage, явно labelled demo tasks загружаются только в своём разделе; delayed BFCache actor switch очищает данные, ошибок нет. Mobile CTA44 после CSS; финальные FE104/104, ESLint/build повторно прошли после CSS. Mock не actual PG или полный WCAG audit. Новой миграции нет, пользовательский WebStorm сервер и обычная dev БД не изменены. No main/push/deploy.