# Общая библиотека внешних тестов — план реализации

Дата: 01.01.2027. Статус: пользователь разрешила реализацию обеих ролей; код и миграции ещё не проверены.
Исходная точка: локальная dev, e875e8c; нормальная dev-БД после №26 (по последнему checkpoint).
Связь с roadmap: расширение уже реализованных модулей библиотеки тестов, назначения и результатов; не новый самостоятельный клинический модуль. Roadmap проверен по локальному исходнику ../ai_micro-saas_roadmap/src/entities/course/model/course.ts (foundation, practice, mvp, quality).

## 1. Зачем и что увидит пользователь

Администратору не нужно повторно создавать вопросы теста, который уже существует на другом сайте. Он добавляет карточку, а психолог использует её как готовый источник назначения.

Пример: администратор добавляет публичную HTTPS-ссылку на тест темперамента Белова из каталога KsM, проверяет, что это именно нужный тест, указывает понятное название и подтверждает публикацию. Психолог выбирает карточку, назначает её конкретному клиенту. Клиент нажимает «Пройти тест» и осознанно открывает внешний сайт в новой вкладке; в Golden Orbit возвращается к назначению. Психолог вручную вносит полученный результат существующим механизмом, только если методика/версия и схема результата определены. Сам переход по ссылке не означает завершения теста.

Не копируем вопросы, ключи, шкалы, клинические расшифровки или чужие изображения без соответствующих прав. Не предполагаем, что совпадение названия подтверждает совпадение версии. Источник примеров: https://www.ksmpsychology.org/tests. Сайт может давать ссылку на страницу с несколькими тестами либо ссылку на форму; администратор обязан проверить именно конечную публичную страницу нужного теста. Не наполняем каталог фиктивными карточками.

## 2. Текущее состояние (AS-IS)

Проверены локальные файлы:
- phychology.flow_front/src/features/manage-test-templates/ui/TemplateWorkspace.tsx — администратор видит встроенные опубликованные тесты и черновики; вкладка личных внешних ссылок есть только у психолога.
- phychology.flow_back/src/modules/test-templates/{test-template.routes.ts,test-template.repository.ts,test-template.schemas.ts}: test_templates, test_template_versions, test_template_drafts, личные external_test_links; последний тип является private reference, не общим каталогом.
- phychology.flow_back/src/modules/test-assignments/{assignment.schemas.ts,assignment.service.ts,assignment.repository.ts}: EXTERNAL уже поддерживает снапшот title/url/sourceNote, optional methodVersionId, только одно прохождение (schedule.mode=single); BUILT_IN поддерживает существующие сценарии серий, их не меняем.
- Модуль external-results: метаданные версии внешней методики принадлежат конкретному психологу; существующие права доступа и ручной ввод сохраняем. Глобальная карточка ссылки — не глобальный ключ оценивания и не автоматическое создание версии методики.
- phychology.flow_front/src/features/manage-assignments — существующие UI/model и клиентский переход.
- [Библиотека](test-library-checkpoint.md), [Назначения](test-assignments-checkpoint.md), [Внешние результаты](external-results-checkpoint.md), [Границы слоёв](layer-boundaries.md).

Нынешняя externalHttpsUrl проверяет синтаксис публично выглядящего HTTPS-адреса (без query, userinfo, нестандартного порта, IP, локальных доменов, управляющих символов); допускает fragment. Она намеренно не делает DNS/HTTP, поэтому не является защитой серверной загрузки URL. Эту границу нельзя размывать.

## 3. Границы MVP и рекомендуемый подход

Первая часть трёх способов (PDF отдельным срезом ниже) в кабинете ADMIN; у PSYCHOLOGIST действуют личные аналоги:
1. «Создать встроенный тест» — существующая форма вопросов, без изменений.
2. «Добавить внешний тест по ссылке» — карточка с названием, адресом, источником, необязательной обложкой.

В карточке видны название-ссылка, обложка, метка «Внешний тест», домен источника, состояние. Администратор и психолог могут явно открыть ссылку/предпросмотр. У клиента ссылка доступна только в открытом назначении конкретного клиента. Клик по названию/кнопке перехода не создаёт назначение, результат, прогресс. Не вставляем внешнюю страницу в iframe.

Обложка: сразу показываем встроенное нейтральное оформление Golden Orbit; администратор может выбрать из собственных иллюстраций (ключ из ограниченного списка). Предусматриваем отдельный следующий срез «Получить предпросмотр по ссылке»: только явно разрешённые публичные источники, метаданные названия и, при подтверждённых правах, разрешённое изображение. Предпросмотр — предложение, не доверенный источник; его можно изменить, отклонить или оставить собственную обложку. Если один сайт отдаёт одинаковый Open Graph для всех тестов, не выдавать общую картинку/название за карточку конкретного теста. Ошибка предпросмотра не мешает ручному добавлению. Не загружаем произвольные внешние картинки в браузере клиента.

Альтернативы:
- Добавить EXTERNAL в test_templates: переиспользование списка, но смешивает редактор вопросов, публикацию и правила скоринга, затрагивает существующие инварианты. Не рекомендуется сейчас.
- Добавить global/owner в external_test_links: ломает существующий owner-only контракт и жизненный цикл личных ссылок. Не рекомендуется.
- Отдельный каталог external catalog с версиями и существующим назначением EXTERNAL: минимум изменений в проверенном механизме, ясное разделение ссылок и клинических версий. Рекомендуется. Без новых сервисов, ORM или новой зависимости на первом шаге.

## 4. Пользовательские сценарии

### Администратор
- В существующей странице выбирает тип создания. Новая вкладка «Внешние тесты» с фильтрами опубликованных, черновиков, архива и поиском по названию/домену; пустое состояние, без моков.
- Заполняет URL, название (человеческое, кликабельное), при желании заметку об источнике и выбирает обложку. Предпросмотр показывает точный URL/домен и то, что увидит психолог. При сохранении — серверная проверка, при дублировании URL — понятно сообщить о существующей карточке; не терять fragment (разные тесты на общей странице).
- Сохранить черновик/возобновить, отдельно опубликовать. При редактировании опубликованного создаётся новая черновая версия, прежняя остаётся доступна до публикации. Архивировать — убрать из новых выборов; ранее выданные назначения не изменять. Повторная публикация возможна после проверки новой версии. Нет безусловного удаления или автоматической публикации.
- Опечатка/недоступный сайт: редактирует будущую версию, с историческими назначениями работает психолог; для опасной ссылки отдельная явная блокировка конкретного URL/версии (см. п. 7), не тихая подмена.

### Психолог
- В «Библиотеке тестов» видит общий опубликованный каталог рядом со встроенными и своими личными ссылками; отдельные источники явно различимы. Не может редактировать глобальный каталог. Личный direct link остаётся как раньше.
- В карточке выбранного клиента → «Новое назначение» → «Внешний тест» → «Из общей библиотеки» → выбрать карточку → проверить дату/источник → подтвердить. Можно также открыть внешний тест для знакомства, не создавая назначение. Если загруженная версия устарела/архивирована, обновить выбор и снова подтвердить. Не назначать автоматически при сохранении карточки или переходе этапа.
- Сохраняется ровно один источник на одно назначение; существующая логика одиночного внешнего прохождения. Настройка версии методики для ручного результата остаётся у психолога, с проверкой владельца. Без метаданных результат не выдумывается и невозможны расчёт/график от клика на ссылку.
- Не добавлять внешние ссылки в автоматические рекомендации этапов и плановые серии этим срезом: это отдельное продуктовое решение, клинические ответы Юлии ещё ожидаются.

### Клиент
- Видит название назначенного теста, метку внешнего сайта и кнопку/ссылку «Пройти тест». Публичный адрес выдаётся только после проверки session/membership/даты открытия; не в общем списке назначений, до открытия или чужому клиенту.
- Перед переходом нейтральное предупреждение: «Тест откроется на другом сайте. Не вводите личные данные, если это не требуется и не согласовано с психологом. Golden Orbit не получает ответы автоматически». Отметка о завершении и показ результата — только существующий подтверждённый результат с установленными правами. No pressure: новых напоминаний, счётчиков пропусков или принудительного тестирования нет.
- На телефоне карточки и кнопки адаптивны, внешняя страница открывается действием пользователя, без фоновых запросов к источнику. Состояния loading/empty/error/locked/unavailable без фальшивого прогресса.

## 5. Backend, база, API (предлагаемый контракт)

Модуль внешнего каталога в phychology.flow_back/src/modules (external-test-catalog): route/controller → service (роли, публикация, ревизии, транзакции) → repository (pg, параметризованный SQL). Zod strict schemas, существующие admin/session guards, expected actor, lock state, CSRF/Origin для изменяющих операций, ограничение запросов, audit без сырых секретов/ответов. OpenAPI дополняется при реализации.

Предлагаемая аддитивная миграция после №26 (номер уточнить по фактическому ledger):
- external_catalog_tests: id UUID, createdByAdminId (FK по фактической схеме), createdAt, lifecycle DRAFT/ACTIVE/ARCHIVED, currentVersionId (nullable, принадлежит карточке), revision/updatedAt.
- external_catalog_test_drafts: testId, baseVersionId, revision, title, normalizedUrl, sourceNote, coverKey, timestamps. Доступ только админу. Один текущий черновик на карточку.
- external_catalog_test_versions: id, testId, versionNumber, title, normalizedUrl, sourceNote, coverKey (локальный enum/asset key), publishedAt, publishedByAdminId. Опубликованный snapshot неизменяемый, FK/UNIQUE/CHECK, без каскадного удаления истории. Состояние архива на карточке, а не переписывание версии. Обязательный для первого среза реестр external_catalog_blocked_urls: точный канонический URL, причина (без клиентских данных), blockedAt, actorAdminId, active/releasedAt; уникальный активный ключ. Отдельная запись об отзыве блокировки с actor/time, без изменения snapshots. Проверка публикации и новых назначений, включая direct EXTERNAL; транзакционная синхронизация создания/блокировки по каноническому URL (единый согласованный порядок lock, включая случай отсутствия строки).
- Дубли URL: канонизируем тем же валидатором (без удаления fragment); уникальность точного нормализованного URL между активными карточками фиксируется ограничением/транзакцией, проверять повторную публикацию/реактивацию, не смешивать исторические версии. Запрет silent merge.
- Добавить nullable external_catalog_version_id в client_test_assignments (FK к опубликованной версии, ограничение допустимо только EXTERNAL). Старые назначения без этой связи продолжают работать. Точный title/url/sourceNote копируются сервером из опубликованной версии при назначении. Cover не нужен клиентскому API, если не требуется; если нужен, хранить безопасный ключ из версии, отдавать только после проверки доступа; никаких удалённых URL для img.
- Публикация/архив/назначение сериализуются на карточке каталога, CAS expectedRevision/expectedVersionId; согласованный порядок блокировок с assignment card; при replay после архива/републикации сначала проверить тот же owner/card/clientRequestId и сохранённый исходный catalogVersionId, вернуть точный старый результат для точного replay; иной payload → 409. Новое назначение только на текущую доступную версию. Не доверять переданным title/url от клиента при выборе каталога. Прямой EXTERNAL остаётся совместимым. Сравнивать исходный запрос и snapshot без повторного получения изменившейся версии. Не изменять существующие результаты, версии методик, настройки, анкеты, прогресс. При блокировке exact replay сохраняет identity/receipt, но безопасная DTO-проекция возвращает статус BLOCKED и не возвращает URL. Эта же проверка для owner list/detail/create/replay, personal links, psychologist catalog/version и client detail, включая кэш/предпросмотры; admin management может видеть исходный URL только как неактивный текст для разблокировки/аудита. Отдельный discriminated DTO для blocked EXTERNAL (title, status/reason, без URL; sourceNote только согласно прежним правам), ручной результат остаётся доступен по прежним правилам.

REST (имена и DTO проектные, не существующие):
| Метод | Путь после /api/v1 | Назначение |
|---|---|---|
| GET | /admin/external-test-catalog | Список, пагинация, filter/search; черновики и архив |
| POST | /admin/external-test-catalog/drafts | Создать черновик |
| GET / PATCH | /admin/external-test-catalog/:id/draft | Прочитать/изменить черновик, expectedRevision |
| POST | /admin/external-test-catalog/:id/draft | Начать редактирование новой версии существующей карточки, expectedVersionId |
| POST | /admin/external-test-catalog/:id/publish | Подтверждение публикации, expectedRevision/baseVersionId |
| POST | /admin/external-test-catalog/:id/archive | Архивирование, expectedRevision |
| POST | /admin/external-test-catalog/blocks | Заблокировать точный канонический URL, указать нейтральную причину |
| GET | /admin/external-test-catalog/blocks | Прочитать реестр блокировок (администратор, non-clickable URL) |
| POST | /admin/external-test-catalog/blocks/:id/release | Явно снять блокировку после проверки, expectedRevision |
| GET | /psychologist/external-test-catalog | Только активные опубликованные карточки, page/limit/search |
| GET | /psychologist/external-test-catalog/versions/:versionId | Только доступная текущая версия для предпросмотра |
| POST | /psychologist/client-cards/:cardId/assignments | Расширение существующего source: {kind:"EXTERNAL", catalogVersionId, methodVersionId?} взаимоисключающе с прямым {kind:"EXTERNAL",title,url,sourceNote,methodVersionId?} |
| GET | /client/memberships/:membershipId/assignments/:assignmentId | Существующий защищённый detail, выдает EXTERNAL title/url после открытия |

Согласовать точную Zod union (одно значение kind EXTERNAL, отдельные взаимоисключающие формы) и типы на сервисном уровне; не вводить третий persisted assignment kind. Для мутаций администратора создать clientRequestId и scoped receipt (actor + operation + target/payload hash); exact replay возвращает исходный ID/результат операции с тем же HTTP статусом endpoint в безопасной текущей DTO-проекции, mismatch 409. В частности POST создания не создаёт ещё один черновик при потере ответа, повтор publish/archive/block/release не повторяет операцию. CAS сохраняется для новой операции. Уникальность URL проверяется при публикации/реактивации, дубликаты черновиков показываются предупреждением; не сливаются автоматически. Ошибки 422 invalid input (как действующие Zod routes), 401 без входа, 403/404 согласно guards, 409 revision/unavailable/duplicate conflict, 423 locked psychologist, 429 limits. No-store, no-referrer. Пагинация и поиск SQL с bound parameters; без raw HTML. Лимиты title 200, URL 2048, note 500 — как в существующих схемах. Не расширять допустимые URL/параметры автоматически ради одного сайта. Сверить DB CHECK и триггер неизменяемости assignments, не ослаблять защиту; миграции только additive и с обратной совместимостью.

## 6. Frontend

React/Vite/TS, TanStack Query, React Hook Form/Zod, существующая FSD:
- entities/external-test-catalog: DTO, query keys, typed API DAL; без запросов из render и без хранения приватных ссылок в глобальном localStorage.
- features/manage-external-test-catalog: admin UI, model (draft/revision mutations/preview), API; подключить к текущему TemplateWorkspace, не раздваивать страницу администрирования.
- Психолог: библиотека и существующая форма manage-assignments, новый режим источника «из общей библиотеки», заполнение выбора только из server data, подтверждение и сообщение о конфликте. Existing direct links и builtin не регрессируют.
- Клиент: существующий ClientAssignments, EXTERNAL detail, безопасный переход. HTML anchor rel="noopener noreferrer", target="_blank", referrerPolicy="no-referrer"; нет prefetch, iframe, внешнего img. Не открывать окно до пользовательского действия. Проверить lock/logout/account switch и очистку query cache.
- RU/EN, light/dark, 320/375/1440px, keyboard/focus, contrast, aria-label, образец обложки, понятные ошибки, доступное touch-управление. Без новых маршрутов клиента.
- При публикации обновить только нужные query keys; повтор запроса сохраняет исходный request ID и payload; race handling. Авторизация определяется сервером, не только hide UI.

## 7. Безопасность и внешние ресурсы

Trust boundaries: admin browser → API → PostgreSQL; psychologist/browser → scoped API → membership/assignment; client browser → external site только по явному действию. Источник независим, не контролируется продуктом.
- Проверять роли, scope owner и членство, запрет draft/archive в новых назначениях; никакой выдачи клиенту общего каталога. Нет PII, id карты, token, email, псевдонима в URL/fragment/referrer. Не включать сторонние трекеры. Нельзя гарантировать конфиденциальность после перехода на чужой сайт: предупредить пользователя.
- HTML/метаданные — недоверенный текст; не вставлять markup, SVG от внешнего сайта, JS/data/file URL. Валидация на сервере; дубли и обход через повтор запросов, подмену version, полей source/owner. Аудит действий админа с id, типом действия и временем, без клиентских данных.
- Архив означает «не назначать новым», не автоматически отзывать старые. Для действительно опасного источника предусмотреть отдельный привилегированный блок-лист, позволяющий отказать в выдаче URL по старому snapshot, сохранив название, результат и историю. Для MVP запрещённые ссылки проверять при detail и новых назначениях, в том числе direct link с тем же точным URL; не обещать блок всех зеркал домена. Понятное «Ссылка недоступна, обратитесь к психологу». Уже открытая внешняя вкладка не может быть закрыта сервером. Не удалять данные. Отдельный тест при многовкладочной/задержанной загрузке.
- Для автоматического preview (после основного среза): только admin, явная кнопка, точный allowlist проверенных хостов, HTTPS/443, без credentials/cookies/tokens, не произвольный proxy. До каждого соединения проверять канонический host и все A/AAAA (отклонять loopback, private/link-local/reserved, IPv4-mapped IPv6 и metadata), подключаться к проверенному адресу с корректной TLS-проверкой имени, не разрешать DNS rebinding, запрет или повторная строгая проверка каждого redirect, ограничение размера заголовков/декодированного body, времени, частоты и параллелизма. Без выполнения JS; не следовать meta-refresh; не отправлять PII; результат только ограниченный plain text. Не реализовывать через простой fetch URL или browser CORS proxy. Проверка существования источника не является клинической проверкой.
- Изображения: собственная библиотека covers — основной вариант. Если нужны чужие OG-картинки, только после подтверждения разрешения и согласования storage: локально ограниченные растровые ресурсы с декодированием/реэнкодингом, без SVG/EXIF/активного содержимого; проверка типа, размеров и лимита, same-origin выдача, учет происхождения. До этого не скачивать и не хотлинковать. Реальный сайт для preview не сканировать, security regression на локальных синтетических fixtures. Если надежный безопасный network fetch не готов — fallback, не ослаблять валидацию.

## 8. Этапы разработки (после согласования)

1. Зафиксировать архитектуру и точный контракт, проверить текущую dev/миграции и ограничения таблиц, обновить README/catalog/screens/open-questions ссылками на план; выбрать конкретные безопасные источники и оформление.
2. Backend: миграция схемы каталога/версий/привязки snapshots, API admin с draft/publish/archive, доступ психолога, ограничения и тесты; миграция лишь в изолированной test-БД. Ревью схемы и AppSec.
3. Frontend администратора и каталог психолога: два режима, карточки, preview, publish/archive, безопасные обложки, реальные запросы, адаптивность. Дизайн/FE могут работать по зафиксированному контракту параллельно с backend.
4. Интеграция выбора с назначениями и существующим ручным результатом, клиентский переход, блокировка опасной ссылки с сохранением истории; проверить idempotency и права.
5. Полный прогон unit/integration/real browser + test PG, adversarial review, фиксация checkpoint и только после этого объяснить новую миграцию Алине и запросить явное разрешение на обычную dev-БД. Git commit/push и dependencies — в согласованных границах; main/production не трогать.
6. Отдельный защищённый срез автозаполнения названия и обложки после определения источника и прав, не препятствует первому рабочему MVP. Снова security review и E2E. Вариант загрузки изображения только после решения о media storage.

Команда на реализации: архитектор (контракт и границы, порядок блокировок), backend (API/SQL), frontend (UI/model/DAL), дизайнер (карточки, мобильный/темы/языки), AppSec (доступ и сетевые угрозы), независимый reviewer (адверсариальная проверка и регрессии). Не дублировать изменения в одних файлах. Скиллы software-architect, backend-engineer, frontend-development, frontend-design, application-security, code-reviewer. Результаты сохранять в этом каталоге и отдельном checkpoint, включая тесты и незакрытые вопросы.

## 9. Критерии готовности / ручной сценарий

- Администратор создаёт черновик по синтетической безопасной ссылке, видит preview и fallback; психолог не видит его до публикации. Публикация → видит оба психолога; чужие личные ссылки не видны. Редактирование нового snapshot до публикации не меняет старый. Дубли, архив, гонка publish/archive/assign, точный replay/измененный payload, stale revision, повторная публикация, FK/immutability, ошибка сети проверены.
- Создать клиента с синтетическими данными, назначить опубликованную ссылку, подтвердить, повторить запрос; одно назначение. После открытия клиенту доступен exact URL; до срока/чужому/заблокированному — нет. Подмена id, raw fields и methodVersionId другого психолога отклоняется. Клик не создаёт результата.
- Ввести внешний результат уже существующим механизмом при допустимой owner-scoped методике; T‑0 и release сохраняют прежние правила. Старый результат/ссылка/версия не меняются от последующего редактирования карточки. Архив не ломает старое назначение. Явная блокировка опасного URL не удаляет историю; проверяется отсутствие выдачи URL при detail.
- Неправильные протоколы, credentials/query/IP/private host, XSS, duplicate and fragment handling; no-referrer и no prefetch, ноль несанкционированных сетевых запросов, lock между вкладками и смена аккаунта.
- FE/BE полный suite, typecheck/lint/build, реальный Chromium→Vite→Express→изолированный PostgreSQL, RU/EN 2 темы 3 ширины; контроль сохранности данных до/после миграции. Синтетические данные удалены/rollback, временные процессы остановлены. Не выдавать mocked browser за real E2E, физический телефон отдельно.
- Для preview отдельно: воспроизводимые тесты на SSRF/redirect/rebinding/IPv6, таймаут, лимит, wrong MIME, безопасное экранирование, отсутствие картинки/названия, общий OG, отказ источника; независимое AppSec-разрешение.
- Ссылки KsM и клиническая версия/лицензия проверяются администратором/психологом, а не автоматически. В продакшен реальные материалы не публикуются автоматически.

## 10. Открытые решения (не блокируют проектирование базового MVP)

- Источник: точные прямые URL конкретных тестов и право использовать название/изображение; не приравнивать общую страницу сайта к идентичной клинической версии.
- Предпросмотр: разрешить ли администратору отдельное получение метаданных с проверенных доменов; рекомендуем сначала карточку с ручными полями и автоматическим собственным оформлением, затем защищённый preview.
- Покрытие: достаточно ли локального набора обложек в MVP или требуется хранение загруженных изображений? Рекомендация — локальный набор, загрузка отдельно.
- Рекомендации/серии внешних тестов, клинические шкалы и интерпретация — отдельные согласования, не включены.
- Номер/точная форма DB миграции и детали обязательной блокировки опасной ссылки уточняются после архитектурного ревью; применение к обычной БД только по отдельному разрешению.

Дополнительная идея от Алины (01.01.2027): третий способ создания встроенного теста — импорт PDF. См. [отдельный план](admin-pdf-test-import-plan.md). Не смешивать с внешним каталогом, отдельный этап после согласования.

Независимое адверсариальное ревью проекта плана: выявлены неоднозначности обязательной блокировки, безопасной выдачи URL при replay/owner list и повторов admin mutations. Требования уточнены в пунктах 5, 7, 9; проверка реализации и точного контракта ещё впереди.

Реализация разрешена; технический контракт ниже.

## 11. Уточнение двух ролей и последовательность (01.01.2027)

Алина разрешила реализацию. ADMIN: существующий ручной built-in, новая общая внешняя карточка, PDF → глобальный built-in draft. PSYCHOLOGIST: существующий личный ручной built-in, существующая личная ссылка/direct assignment, PDF → личный built-in draft. Дополнительно сохранить опубликованный общий тест (built-in или external) в «Мои тесты» как ссылку на логический объект, без копирования и без назначения. Для сохранения/назначения общего built-in copyAllowed не требуется; создание редактируемой личной копии по-прежнему только при copyAllowed. Личные внешние ссылки не дублировать.

Порядок: #27 (предложена после ledger26) global external lifecycle + favorites + assignment с обязательной блокировкой опасного URL. Если потребуется внутреннее разделение, каталог/избранное первыми, client access только после полного block/assignment gate; не выдавать первый подэтап за завершённый. Следом отдельный текстовый PDF import → editable draft обеих ролей, затем OCR после отдельного spike. Не загружать внешние метаданные/изображения по сети в первом срезе.

### Рабочий технический контракт #27

- Admin paths из §5. Card {id,status:DRAFT|ACTIVE|ARCHIVED,revision,currentVersionId,hasDraft,draftTitle,version:null|ExternalVersionSummary}; draft {id,revision,baseVersionId,title,url,sourceNote,coverKey:DEFAULT}; version summary {id,versionId,versionNumber,title,url?,sourceNote,publishedAt,coverKey:DEFAULT,availability:AVAILABLE|BLOCKED}. id логический, versionId immutable. Админский список {items,page,limit,total}, query status=ALL|DRAFT|ACTIVE|ARCHIVED, search max200, page/limit defaults20 max50. Draft create {clientRequestId,title,url,sourceNote}, PATCH дополнительно expectedRevision и expectedBaseVersionId, start {clientRequestId,expectedVersionId}, publish {clientRequestId,expectedRevision,expectedBaseVersionId}, archive {clientRequestId,expectedRevision}; envelope {draft} / {card}. Separate draft and card revisions. Block create {clientRequestId,url,reason}, release {clientRequestId,expectedRevision}, GET paged; response {block:{id,url,reason,revision,blockedAt,releasedAt}}. Admin blocked URL plain non-clickable control. Scoped exact replay and changed conflict before mutation. No external fetch, neutral local default cover, no upload. Existing role-specific admin cookie / X-Expected-Admin-Id and requireAdminReadOnly→expected→requireAdmin; psych real cookie expected actor same-tx lock.
- Psych GET /api/v1/psychologist/external-test-catalog paged current active, GET /versions/:versionId {item}. GET /api/v1/psychologist/saved-tests?page&limit; PUT / DELETE /api/v1/psychologist/saved-tests/:kind/:id (BUILT_IN logical templateId or EXTERNAL catalog testId, own saved reference, PUT/DELETE без body, responses {saved:boolean}, idempotent). GET {items,page,limit,total}, item {kind,id,savedAt,availability:AVAILABLE|UNAVAILABLE|BLOCKED,item:PublishedSummary|ExternalVersionSummary|null}; stable order, built-in metadata without keys/questions. Save only accessible published global, archived/blocked saved reference retained neutrally and removable; no template copy or retention of unsafe URL.
- Assignment existing endpoint only: strict new source {kind:EXTERNAL,catalogVersionId,methodVersionId?}, mutually exclusive with direct title/url/sourceNote; SINGLE. Server exact active current version, canonical block check, owner methodVersionId validation, immutable provenance+snapshot. Old direct and stage recommendation input unchanged. Replay exact request before current/archive check; changed conflicts. Optional psych catalogVersionId provenance, linkStatus:BLOCKED only when blocked, omit URL; client detail {kind:EXTERNAL,title,linkStatus:BLOCKED} without URL. Existing visible submitted history/results stay as-is. Block guard covers psych, personal/direct/legacy and actual client path; safe projection on replay and cache; archive only future selection, block denies exact URL; no automatic cross-scope publication.
- Lock order psych session→owned card→catalog card→canonical URL xact lock, admin catalog card→same URL lock, URL-only block/release never later acquires card. Favorite locks source only under owner/session scope, no card. Unique canonical URL publication under lock and DB constraint. Verify publish/archive versus assignment, exact block race with direct link, replay after changes, role/actor, save independent of copy policy, no duplicate assignments. Clinical rules/rights not inferred. Ordinary DB approval separate.
