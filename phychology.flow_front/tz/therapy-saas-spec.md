# Техническое задание — SaaS-платформа для психологов

**Версия:** 0.1 · **Дата:** 07.12.2026 · **Статус:** проект для согласования с ментором  
**Рабочее название:** Therapy Platform (не окончательное)  
**Целевой релиз демонстрационного функционального MVP:** 30.04.2027  
**Резерв:** 31.05.2027. Допуск реальных клиентов — отдельно, после проверки безопасности и юридических требований.

> Документ объединяет обсуждение продукта и технические решения. MUST — обязательное требование MVP; SHOULD — желательно, если позволяет срок; LATER — вне MVP; TBD — требует согласования. Предложенные детали API, модели данных, лимитов и инфраструктуры не являются уже утверждёнными решениями. Все примеры используют вымышленные данные.

## 1. Product Vision и цели

### 1.1. Проблема
Частнопрактикующие психологи ведут записи в блокнотах и заметках, составляют задания в PDF, отправляют их клиентам через сторонние каналы и получают ответы в разрозненных форматах. Это затрудняет поиск истории, контроль выполнения и подготовку к следующей сессии.

### 1.2. Решение
Единое цифровое рабочее пространство для психолога и его существующих клиентов. Специалист ведёт карточки и приватные заметки, создаёт интерактивные упражнения, назначает их, получает ответы и оставляет обратную связь. Клиент выполняет задания в браузере, в том числе с телефона.

- Тип: B2B2C Mental Health Micro-SaaS.
- Покупатель: психолог; клиент пользуется кабинетом бесплатно.
- Основное отличие, подлежащее проверке: удобный конструктор упражнений и непрерывная история работы; в будущем — преобразование PDF в интерактивные задания.
- Продукт не оказывает терапию, не ставит диагнозы, не заменяет специалиста, не является экстренной службой или маркетплейсом.
- Первичный сегмент: независимые психологи, регулярно назначающие домашние задания; пилот для совершеннолетних (предложенное ограничение до отдельной правовой оценки несовершеннолетних).

### 1.3. Критерии проверки продуктовой гипотезы
Провести 5–10 интервью, выяснить текущие затраты времени, частоту заданий, способы обмена, причины отказа от альтернатив, готовность тестировать и платить. Цель — 5–10 специалистов, заинтересованных в тестировании, и первый платящий пользователь после допуска к реальной эксплуатации. Метрики пилота: число активированных приглашений, доля назначенных заданий с ответами, повторное использование, субъективная экономия времени. Целевые значения установить после интервью; не выдавать гипотезы за подтверждённый спрос.

### 1.4. Конкурентные референсы из предварительного исследования

| Продукт | Ссылка | Что изучить |
|---|---|---|
| SessionSteps | https://sessionsteps.com/ | Назначение и выполнение заданий, подготовка к сессии |
| Mentavita | https://mentavita.app/for-psychologists | Карточки клиентов, история взаимодействия |
| CBT Flow | https://cbtflow.com/ | Приглашения, приватные заметки, структура работы |
| Eunoia | https://eunoiatherapy.app/en-gb/features/portal/ | Мобильный кабинет, дневник и управление доступом |
| CopingCard | https://links.copingcard.com/cbt-homework/ | Обсуждение упражнений и последовательность заданий |
| Quenza | https://quenza.com/ | Библиотека упражнений, подписочная модель |
| uMore | https://www.umore.app/ | Повторно используемые материалы |

Дополнительные референсы: https://therapy-room.ru/, https://pfndr.ru/, https://neurascope.ru/, https://psychologyast.ru/, https://pathery.app/therapists, https://bridgemind.co.uk/for-patients, https://seansum.ru/. Это список из предыдущего обсуждения, не повторная проверка актуальности функций, тарифов или доступности сайтов. Не копировать чужие материалы, дизайн или защищённые упражнения без разрешения.

## 2. Scope MVP

| ID | Возможность | Приоритет |
|---|---|---|
| S01 | Регистрация психолога, подтверждение email, вход, выход, сброс пароля | MUST |
| S02 | Workspace, три роли, изоляция данных | MUST |
| S03 | Карточки клиентов, архив, приглашения | MUST |
| S04 | История проведённых сессий и приватные заметки | MUST |
| S05 | Базовый конструктор и библиотека собственных шаблонов | MUST |
| S06 | Назначение, черновик ответа, отправка, проверка и комментарии | MUST |
| S07 | Кабинет клиента, адаптивность, уведомления | MUST |
| S08 | Отдельная минимальная админка, два персональных аккаунта, MFA, аудит | MUST |
| S09 | Защита данных, экспорт/удаление по утверждённой процедуре, тесты, деплой | MUST |
| S10 | Хронология в карточке клиента | MUST (простой список событий) |
| S11 | Предварительная сводка перед сессией без ИИ | SHOULD |
| S12 | Личный дневник и добровольное предоставление доступа | LATER (не путать с заданием-дневником) |
| S13 | Тарифы/лимиты и feature flags | SHOULD (простая конфигурация, без платежей) |
| S14 | PDF, вложения, AI PDF-to-Interactive, ИИ-анализ | LATER |
| S15 | Чат, Socket.IO, звонки, аудио, запись встреч, календарь консультаций | LATER |
| S16 | Мобильное приложение, онлайн-платежи, клиники, команды, маркетплейс | LATER |

Не включать сложный drag-and-drop, совместное редактирование, условные ветвления форм, автоматические клинические оценки, внешние интеграции и расширенную аналитику до проверки базового сценария. Любое изменение scope согласовывается с владельцем продукта и ментором.

## 3. Участники и модель доступа

- **Алина:** владелец продукта и основной Fullstack Developer; требования, разработка, тестирование, документация, обратная связь.
- **Senior Developer / Mentor:** консультации, архитектурное и security review, помощь с инфраструктурой; предполагается предоставление сервера. Не считать его полноценным вторым исполнителем и не закладывать его часы в дедлайн.
- **Психологи:** предметные эксперты и тестировщики; не предоставляют реальные записи в dev/staging.
- **Юрист/специалист по защите данных:** внешний консультант перед пилотом; объём участия TBD.

### 3.1. Роли
`PSYCHOLOGIST`, `CLIENT` — роли в рабочем пространстве; `ADMIN` — отдельная глобальная административная роль. Workspace — граница tenant. На MVP один владелец на workspace; модель членства позволяет в будущем поддерживать несколько специалистов, но совместный доступ не реализуется. Один аккаунт клиента может быть связан с разными специалистами через отдельные карточки/членства, без обмена данными между ними; если это усложняет первую версию, поддержку нескольких связей согласовать отдельно до реализации.

| Действие | Admin | Psychologist | Client |
|---|---|---|---|
| Управление статусами аккаунтов | Да, метаданные | Нет | Нет |
| Управление своим профилем | Да | Да | Да |
| Создание карточки/приглашение | Нет | В своём workspace | Нет |
| Чтение карточек клиентов | Нет | Только свои | Только доступная часть собственной карточки |
| Приватные заметки и записи сессий | Нет | Только свои | Нет через обычный интерфейс |
| Создание и публикация шаблонов | Нет | Только свои | Нет |
| Назначение упражнений | Нет | Только своим клиентам | Нет |
| Чтение черновика ответа | Нет | Нет | Только свой |
| Отправка ответа | Нет | Нет | Только свой |
| Чтение отправленного ответа | Нет | Только свой клиент | Только свой |
| Проверка и возврат задания | Нет | Только свой клиент | Нет |
| Комментарии | Нет | Только своё задание | Только своё задание |
| Операционный аудит | Да, без содержания | SHOULD: свои события | Нет |
| Тарифы/флаги | SHOULD | Просмотр своих | Нет |

### 3.2. Правила авторизации
- Deny by default; проверять роль, активное членство, принадлежность ресурса и допустимость действия на сервере при каждом запросе. UI guard — только UX.
- Не доверять `workspaceId`, `clientId`, `role` и другим значениям из тела/URL без проверки. Запрещены mass assignment и самостоятельное повышение роли.
- Никакого обхода tenant isolation через вложенные ресурсы, списки, экспорт, уведомления или угадывание UUID.
- Админка не предоставляет impersonation, чтение терапевтического контента или произвольный SQL. Доступ root/DBA владельца сервера является отдельным риском и должен ограничиваться организационно и технически; нельзя обещать абсолютную недоступность данных инфраструктурному администратору.
- Блокировка аккаунта прекращает доступ и отзывает сессии. Права пациента на доступ к данным по закону не отменяются отсутствием экрана приватных заметок; такие запросы обрабатываются отдельно.

## 4. Функциональные требования

### FR-01. Регистрация психолога и аутентификация

**MUST.** Публичная регистрация только психолога: email, пароль, отображаемое имя, принятие условий и ознакомление с уведомлением о конфиденциальности. Статус специалиста не равен подтверждённой квалификации; процедура проверки квалификации TBD. Для пилота можно ограничить регистрацию allowlist.

- Нормализованный уникальный email; пароль хранится только в виде Argon2id hash. Предложение: минимум 12 символов, поддержка длинных паролей и менеджеров паролей.
- Одноразовое подтверждение email; срок действия предлагается 24 часа, повторная отправка с rate limit. До подтверждения нет доступа к данным клиентов.
- После подтверждения создать workspace и членство атомарно и идемпотентно.
- Login выдаёт случайный opaque session token через защищённую cookie; в БД хранится hash токена. Logout отзывает серверную сессию.
- Восстановление пароля: одинаковый ответ для существующего и несуществующего email; одноразовый токен, предлагаемый TTL 30 минут, отзыв остальных сессий после сброса.
- Ограничение попыток входа/отправки писем; не раскрывать наличие аккаунта публичными ответами.
- Админ не может зарегистрироваться через публичную форму; персональные аккаунты создаются защищённой операционной процедурой.

**Приёмка:** неподтверждённый пользователь не может создать клиента; повторная активация не создаёт второй workspace; просроченный/использованный токен не работает; после выхода или блокировки прежняя cookie недействительна.

### FR-02. Кабинет психолога

**MUST.** Dashboard показывает количество активных клиентов, назначенных заданий и отправленных ответов на проверке; без диагноза, оценки психического состояния и данных других tenant. Список клиентов: поиск по отображаемому имени, фильтр статуса, пагинация.

Карточка: отображаемое имя/псевдоним, необязательный email для приглашения, дата создания, статус, история сессий, список заданий, приватные заметки. Не собирать адрес, паспорт, дату рождения, медицинские сведения структурированными полями без обоснованной необходимости. Создание карточки возможно до подключения клиента. Редактирование имени, архивирование, восстановление — доступны владельцу; окончательное удаление только по утверждённому процессу хранения данных.

**Приёмка:** психолог видит только собственные карточки; архивный клиент исключён из активного списка и не получает новых заданий; прежний доступ клиента и хранение данных при архивировании определяются отдельной политикой (по умолчанию приостановить доступ, не уничтожать историю).

### FR-03. Приглашение клиента

**MUST.** Психолог создаёт карточку, задаёт email и отправляет приглашение. Токен криптографически случайный, хранится в виде hash; привязан к карточке, workspace и email; одноразовый, предлагаемый срок 72 часа. Психолог видит статусы pending/accepted/expired/revoked и может отозвать/переотправить приглашение (старое аннулируется).

Клиент открывает ссылку, знакомится с документами, подтверждает владение email, устанавливает собственный пароль либо входит существующим аккаунтом с совпадающим подтверждённым email. Backend в одной транзакции связывает карточку и аккаунт, создаёт членство и помечает токен использованным. Запрещены установка пароля психологом и автоматическое объединение карточек по совпадению имени/email.

**Приёмка:** просроченный, отозванный, повторный или чужой токен не создаёт доступ; конкурентные запросы не создают двойное членство; до принятия приглашения клиент не видит карточку.

### FR-04. Сессии и приватные заметки

**MUST.** Психолог фиксирует дату проведённой сессии и текст приватной заметки. Это журнал встреч, а не система бронирования или видеосвязь. Можно добавлять заметки, редактировать свои записи, просматривать историю в обратном хронологическом порядке. Дата хранится в UTC, отображается в часовом поясе пользователя. Изменения фиксируются в аудите без текста заметок. Удаление/история редакций согласуются с требованиями хранения; в первой версии — архивирование вместо необратимого удаления до согласования.

**Приёмка:** клиент, другой психолог и admin не могут получить текст заметок ни через API, ни через timeline, экспорт обычного кабинета, поисковую выдачу или уведомления.

### FR-05. Therapy Builder и библиотека шаблонов

**MUST.** Психолог создаёт шаблон, вводит название и описание, добавляет/удаляет/переставляет поля, задаёт обязательность, варианты и ограничения, предварительно просматривает клиентскую форму, сохраняет черновик и публикует версию. В MVP достаточно кнопок вверх/вниз; drag-and-drop не обязателен.

| Тип поля | Правила |
|---|---|
| `instruction` | Инструкция без ответа; plain text |
| `short_text` | Однострочный текст, maxLength |
| `long_text` | Многострочный текст, maxLength |
| `single_choice` | Один вариант из заданного набора |
| `multi_choice` | Несколько уникальных вариантов |
| `scale` | Целое число в диапазоне min/max, шаг 1 |
| `date` | ISO date без времени |
| `table` | SHOULD: фиксированная небольшая таблица текстовых полей; отложить при риске сроков |

Шаблон хранится в `assignment_templates`; каждая опубликованная версия — отдельная неизменяемая запись `template_versions`. Назначение ссылается именно на неё. Редактирование опубликованного шаблона создаёт новый черновик; архивирование не ломает старые задания. Запрещён произвольный HTML/JS в схеме, пользовательские скрипты, импорт непроверенного контента и автоматические диагнозы. Стабильные ID полей, версионируемая схема, серверная проверка структуры и ответов. Лимиты на MVP (предлагаемые): до 50 полей, до 20 вариантов, 10 000 символов длинного ответа, размер схемы до 256 KiB; утвердить по тестам.

Пример схемы:

```json
{
  "schemaVersion": 1,
  "title": "Дневник мыслей",
  "fields": [
    {"id": "f1", "type": "instruction", "label": "Опишите ситуацию"},
    {"id": "f2", "type": "long_text", "label": "Что произошло?", "required": true, "maxLength": 2000},
    {"id": "f3", "type": "scale", "label": "Интенсивность эмоции", "required": false, "min": 0, "max": 10},
    {"id": "f4", "type": "multi_choice", "label": "Эмоции", "required": false, "options": [{"id":"o1","label":"Радость"},{"id":"o2","label":"Грусть"}]}
  ]
}
```

**Приёмка:** психолог публикует шаблон и назначает его; клиент видит те же поля; изменение шаблона не изменяет старые задания; сервер отвергает неизвестные типы, дубли ID, ответы на инструкции и значения вне допустимого диапазона.

### FR-06. Назначение и выполнение заданий

**MUST.** Психолог выбирает активного клиента и опубликованную версию шаблона, задаёт необязательный срок и инструкции. Задание появляется у клиента и в кабинете специалиста. Клиент открывает форму, сохраняет черновик и отправляет ответ. Черновик доступен только клиенту, не отправляется психологу до явного подтверждения. Сервер валидирует ответ по исходной версии; неизвестные поля отклоняются. Автосохранение SHOULD (с задержкой, отображением статуса и защитой от перезаписи более свежей версии); ручное сохранение MUST.

Состояния:

```mermaid
stateDiagram-v2
  [*] --> assigned
  assigned --> in_progress: save draft
  assigned --> submitted: submit
  in_progress --> submitted: submit
  submitted --> reviewed: accept
  submitted --> revision_requested: return
  revision_requested --> in_progress: save revision
  revision_requested --> submitted: resubmit
  assigned --> cancelled: cancel
  in_progress --> cancelled: cancel
```

- `overdue` — вычисляемый признак по сроку, а не отдельное состояние; просрочка не запрещает отправку.
- Отправленная попытка неизменяема; при возврате создаётся новая попытка, предыдущая сохраняется. Повторный submit не создаёт дубликат. Для конкурентных изменений — version/optimistic locking и `409 Conflict`.
- Психолог может принять или вернуть ответ с комментарием. Клиент видит обратную связь. Комментарии привязаны к конкретному заданию, не являются общим чатом.
- Отмена после отправки не входит в MVP; дальнейшая архивизация по политике хранения.

**Приёмка:** сквозной сценарий от публикации до принятия работает на мобильном и десктопе; некорректные переходы отклоняются; клиент не может изменить отправленный ответ; психолог не видит черновики; повторный запрос не создаёт вторую попытку.

### FR-07. Кабинет клиента

**MUST.** Главная: назначенные, незавершённые, отправленные и проверенные упражнения; детали задания, форма ответа, история собственных отправок, комментарии, уведомления, профиль, выход. Mobile First. Если подключено несколько workspace, клиент явно переключает контекст; никакой агрегации чужих карточек. Отдельный самостоятельный дневник — LATER; упражнения в виде дневника доступны через конструктор.

Клиенту явно сообщается, что сервис не предназначен для срочной помощи, а ответы специалиста не гарантированы немедленно. Не показывать приватные заметки или внутренние метрики.

### FR-08. Уведомления

**MUST.** Внутри приложения: новое задание, отправленный ответ, комментарий/результат проверки, приглашение (психологу — статус). Непрочитанные/прочитанные; сервер проверяет получателя. Email необходим для подтверждения, сброса пароля и приглашения; уведомления о заданиях по email — SHOULD, без текста, названия чувствительных упражнений и личной информации, только нейтральное сообщение и ссылка на авторизованный кабинет. Повторная доставка с ограничением попыток; не логировать адрес и токены без необходимости. Для надёжности использовать простую таблицу outbox/worker при необходимости, не внедрять отдельный брокер на MVP.

### FR-09. Административная панель

**MUST.** Отдельная SPA с начала проекта; минимальная функциональность появляется параллельно с модулями API. Два персональных аккаунта — Алина и ментор; MFA обязательно, общие пароли запрещены.

- Dashboard: агрегированное число аккаунтов, workspace, технические показатели без клинического контента.
- Users/Psychologists: список минимальных метаданных, статус, блокировка/разблокировка с причиной и отзывом сессий.
- Audit Logs: административные и security-события, фильтры и пагинация, без payload заметок и ответов.
- System Health: статус API/БД, без конфигурации, секретов и деталей внутренних исключений.
- Admins: создание/отзыв административного доступа через контролируемую процедуру; UI управления ролями — SHOULD, не разрешать удаление последнего активного администратора.
- Plans/Feature flags: SHOULD, серверная проверка лимитов; платежи/биллинг — LATER.
- Support: ручной канал без пересылки клиентских данных; полноценный модуль — LATER.

**Приёмка:** без MFA нет доступа к административным действиям; обычная cookie/роль не дают доступ к `/admin`; админ не читает содержимое сессий и ответов; блокировки отражены в аудите.

### FR-10. Управление данными и конфиденциальность

**MUST до реального пилота.** Версионирование уведомлений о конфиденциальности и условий; фиксировать принятие условий и отдельно согласие там, где оно является надлежащим основанием. Предусмотреть процедуру запроса доступа, исправления, экспорта, удаления/ограничения обработки, проверки личности и регистрации исполнения. Состав экспорта, исключения, сроки хранения и законные основания утверждаются до обработки реальных данных. Не обещать мгновенное уничтожение резервных копий; документировать цикл их удаления. Экспорт не должен включать чужие данные или обходить ограничения на доступ к записям; для юридических запросов — контролируемый процесс вне обычного UI. Не блокировать законные запросы из-за тарифа.

## 5. UX/UI и маршрутизация

React SPA, React Router, адаптивные кабинеты. Светлая/тёмная темы SHOULD; контраст WCAG 2.2 AA как проектная цель, проверять клавиатурную навигацию, focus, labels, сообщения об ошибках, доступность шкал. Минимум анимации; отсутствие стигматизирующих оценок. Русский язык — предложенный старт, строки вынести для будущей локализации.

| Приложение | Маршруты (предлагаемые) |
|---|---|
| Web public | `/login`, `/register`, `/verify-email`, `/forgot-password`, `/reset-password`, `/invite`, `/privacy`, `/terms` |
| Psychologist | `/psychologist/dashboard`, `/psychologist/clients`, `/psychologist/clients/:id`, `/psychologist/clients/:id/sessions`, `/psychologist/templates`, `/psychologist/templates/:id/edit`, `/psychologist/assignments/:id`, `/settings` |
| Client | `/client/dashboard`, `/client/assignments`, `/client/assignments/:id`, `/client/history`, `/settings` |
| Shared | `/notifications`, страницы 403/404/500 |
| Admin SPA | `/login`, `/mfa`, `/dashboard`, `/users`, `/psychologists`, `/audit`, `/health`, `/settings` |

Каждый асинхронный экран: loading, empty, error, retry, success; формы — disabled pending, validation, подтверждение опасных действий, предупреждение о несохранённых изменениях. Ошибки без чувствительного контекста. После logout/смены workspace очищать Query cache и клиентское состояние. Не хранить ответы, заметки, auth token в localStorage, sessionStorage, service-worker cache или аналитических событиях.

## 6. Технологический стек и архитектурные решения

| Слой | Технология |
|---|---|
| Frontend | React, Vite, TypeScript, React Router (SPA) |
| Server state | TanStack Query |
| Client state | React state/context; Redux Toolkit только при обоснованной необходимости |
| Forms/validation | React Hook Form, Zod |
| UI | Radix UI, SCSS Modules, Storybook (SHOULD) |
| Backend | Node.js LTS, Express, TypeScript, REST |
| DB | PostgreSQL, SQL, `pg` (node-postgres), connection pool |
| Migrations | `node-pg-migrate` |
| Auth | Argon2id, серверные opaque sessions, secure HTTP-only cookies |
| Email | Nodemailer/транзакционный провайдер (TBD) |
| API docs | OpenAPI/Swagger |
| Logs | Pino с редактированием чувствительных полей |
| Tests | Vitest, Supertest, Playwright |
| Infra | Docker, Docker Compose, reverse proxy, TLS, CI/CD |
| Repository | pnpm workspaces, Monorepo, Git |

**ADR-001:** не использовать Prisma, Drizzle или другой ORM в MVP. SQL-запросы параметризованы, Repository Pattern, миграции с первого дня. Возможность подключения ORM в будущем без обещания полностью бесшовной миграции.

**ADR-002:** modular monolith, единый API с границами модулей. Не внедрять NestJS, микросервисы, Kubernetes, Redis без подтверждённой необходимости. Переход на NestJS возможен после MVP, не обязателен.

**ADR-003:** раздельные web/admin SPA, отдельные административные сессии, проверка прав на сервере.

**ADR-004:** структурированные формы в JSONB, неизменяемые версии, серверная валидация.

### 6.1. C4 — контекст и контейнеры (предварительно)

```mermaid
flowchart LR
  P[Психолог] --> W[Web SPA]
  C[Клиент] --> W
  A[Администратор] --> AD[Admin SPA]
  W --> API[Express REST API]
  AD --> API
  API --> DB[(PostgreSQL)]
  API --> MAIL[Email provider]
  API --> LOG[Operational logs / metrics]
  DB --> BACKUP[Encrypted backups]
```

Объектное хранилище — LATER при появлении файлов; не внедрять ради будущего функционала.

### 6.2. Monorepo

```text
therapy-platform/
  apps/
    web/                 # психолог + клиент
    admin/               # отдельная SPA
    api/
      src/
        modules/
          auth/ users/ workspaces/ clients/ invitations/
          sessions/ notes/ templates/ assignments/
          notifications/ admin/ audit/ privacy/
        shared/
          db/ middleware/ errors/ security/ config/
        app.ts
        server.ts
      migrations/
      tests/
    landing/             # SHOULD, простой лендинг
  packages/
    ui/
    contracts/           # публичные DTO / Zod schemas
    config/
  docs/
    adr/ api/ architecture/ security/ runbooks/
  infra/
  pnpm-workspace.yaml
  docker-compose.yml
  .env.example
```

Внутри каждого Backend-модуля: routes/controller → service → repository → pg/PostgreSQL. Controller разбирает HTTP, service реализует use cases и транзакции, repository выполняет SQL. Общие DTO не включают приватные серверные сущности. Транзакция использует один выделенный `PoolClient` от BEGIN до COMMIT/ROLLBACK; освобождать в finally. Не использовать `pool.query` для отдельных шагов общей транзакции. Динамические имена колонок и сортировки — только allowlist, не конкатенация произвольного ввода. Репозитории принимают проверенный tenant context, а не доверяют параметрам UI.

### 6.3. Деплой и домены

Условные адреса `example.com` (лендинг), `app.example.com` (web), `admin.example.com` (admin). Предпочтительный вариант MVP: reverse proxy маршрутизирует `/api/v1` каждого SPA в общий Express, сохраняя same-origin cookies и уменьшая CORS. На admin host разрешены только необходимые admin/auth маршруты; на app host admin маршруты закрыты. Дополнительный `api.example.com` — необязательный вариант, если есть необходимость публичного API; отдельно согласовать CORS/CSRF. Доменное имя TBD.

## 7. Модель данных PostgreSQL (логическая схема)

UUID PK; `timestamptz` для временных меток, `date` для календарных дат; FK, NOT NULL, CHECK, UNIQUE; индексы под реальные запросы. Sensitive content обозначен `*`. Физическая стратегия шифрования, ключей и поиска согласуется в security design до реальных данных; это не готовый DDL.

| Таблица | Основные поля и ограничения |
|---|---|
| `users` | id, email_normalized UNIQUE, password_hash, display_name, status, email_verified_at, created_at, updated_at |
| `admin_accounts` | user_id PK/FK, status, MFA secret encrypted или идентификатор внешнего MFA, created_at; отдельная глобальная привилегия |
| `workspaces` | id, owner_id FK, name, status, created_at; UNIQUE(owner_id) на MVP |
| `workspace_members` | workspace_id, user_id, role, status; UNIQUE(workspace_id,user_id); правила роли/членства |
| `clients` | id, workspace_id, user_id nullable, display_name*, invite_email*, status, created_at, archived_at; UNIQUE(workspace_id,user_id) для связанных карточек |
| `auth_sessions` | id, user_id, token_hash UNIQUE, audience(web/admin), expires_at, idle_expires_at, revoked_at, mfa_verified_at |
| `auth_tokens` | id, user_id, purpose, token_hash UNIQUE, expires_at, consumed_at |
| `invitations` | id, workspace_id, client_id, email*, token_hash UNIQUE, expires_at, accepted_at, revoked_at, invited_by |
| `sessions` | id, workspace_id, client_id, session_at, author_id, archived_at |
| `private_notes` | id, workspace_id, session_id, author_id, body*, created_at, updated_at, archived_at |
| `assignment_templates` | id, workspace_id, author_id, title*, status, created_at |
| `template_versions` | id, workspace_id, template_id, version_no, schema_jsonb*, status(draft/published), published_at; UNIQUE(template_id,version_no) |
| `assignments` | id, workspace_id, client_id, template_version_id, assigned_by, instructions*, due_at, status, row_version, created_at |
| `submissions` | id, workspace_id, assignment_id, attempt_no, author_id, answers_jsonb*, status(draft/submitted), submitted_at, row_version; UNIQUE(assignment_id,attempt_no) |
| `assignment_comments` | id, workspace_id, assignment_id, author_id, body*, created_at |
| `notifications` | id, workspace_id nullable, recipient_user_id, type, resource_id, read_at, created_at; no clinical payload |
| `legal_documents` | id, type, version, published_at, content_hash, reference; UNIQUE(type,version) |
| `consents` | id, user_id, workspace_id nullable, document_id, purpose, action, recorded_at (append-only события там, где применимо) |
| `privacy_requests` | id, requester_id, workspace_id nullable, type, status, received_at, completed_at; минимум метаданных |
| `audit_logs` | id, actor_id, workspace_id nullable, action, resource_type, resource_id, outcome, request_id, created_at; без текстов и токенов |
| `plans` / `subscriptions` | SHOULD: код, лимиты, workspace_id, статус, период; без платёжных данных |
| `email_outbox` | SHOULD: id, message_type, recipient reference, status, attempts, next_attempt_at; секреты доставки с ограниченным сроком и удалением |

Статические permissions можно хранить в коде на MVP; таблицы `roles`, `permissions`, `role_permissions` нужны только при реальной потребности в динамической конфигурации. Не дублировать глобальную и workspace роль без причины.

```mermaid
erDiagram
  USERS ||--o{ WORKSPACE_MEMBERS : joins
  WORKSPACES ||--o{ WORKSPACE_MEMBERS : contains
  WORKSPACES ||--o{ CLIENTS : owns
  USERS o|--o{ CLIENTS : links
  CLIENTS ||--o{ INVITATIONS : receives
  CLIENTS ||--o{ SESSIONS : has
  SESSIONS ||--o{ PRIVATE_NOTES : contains
  WORKSPACES ||--o{ ASSIGNMENT_TEMPLATES : owns
  ASSIGNMENT_TEMPLATES ||--o{ TEMPLATE_VERSIONS : versions
  TEMPLATE_VERSIONS ||--o{ ASSIGNMENTS : defines
  CLIENTS ||--o{ ASSIGNMENTS : receives
  ASSIGNMENTS ||--o{ SUBMISSIONS : attempts
  ASSIGNMENTS ||--o{ ASSIGNMENT_COMMENTS : discussion
  USERS ||--o{ AUTH_SESSIONS : authenticates
```

### 7.1. Изоляция и миграции

- На tenant-таблицах `workspace_id NOT NULL`. Составные FK `(workspace_id, resource_id)` с соответствующими UNIQUE предотвращают межтенантные ссылки. Индексы: `(workspace_id, status)`, `(workspace_id, client_id, created_at)`, `(workspace_id, assignment_id)`, `(recipient_user_id, read_at)`, `(workspace_id, created_at)` для аудита; проверять EXPLAIN при необходимости.
- RLS как дополнительная защита: проектировать политики для tenant и клиентского ownership; включить и протестировать до пилота либо согласовать документированную эквивалентную защиту с security reviewer. Runtime role не owner, не superuser, без BYPASSRLS. Контекст запроса передавать transaction-local (`set_config(..., true)`), не оставлять tenant в pooled connection; отсутствие контекста = deny. RLS не заменяет проверки service, а приложение с доступом к БД остаётся доверенным компонентом.
- Отдельный migration role, минимум прав runtime, admin API не использует привилегированный clinical DB role. Миграции версионируются, проверяются на чистой БД и обновлении предыдущей версии; резервная копия перед опасными изменениями; rollback/forward-fix описываются. Seed только синтетический.

## 8. REST API (предварительный контракт)

Base path `/api/v1`. JSON; UTC ISO-8601; UUID. Успешные ответы: `200`, `201`, `204`. Ошибки: `400` malformed, `401` unauthenticated, `403` forbidden, `404` отсутствующий/недоступный tenant resource, `409` conflict, `422` validation, `429` rate limit, `500` generic. Единая форма ошибки, без stack trace:

```json
{"error":{"code":"VALIDATION_ERROR","message":"Проверьте поля","fields":{"title":"Обязательное поле"},"requestId":"demo-id"}}
```

Списки: `limit` (default 20, max 100) и cursor/offset (выбрать единый вариант при реализации); allowlist фильтров; стабильная сортировка. Workspace context в маршруте `/workspaces/:wid` или проверенном текущем контексте, но всегда явная авторизация. Ниже `W` = `/workspaces/:wid`; все пути относительно base path.

| Method | Endpoint | Доступ / назначение |
|---|---|---|
| POST | `/auth/register` | public, психолог |
| POST | `/auth/verify-email`, `/auth/resend-verification` | public, token/email |
| POST | `/auth/login`, `/auth/logout` | login public; logout auth |
| POST | `/auth/forgot-password`, `/auth/reset-password` | public, ограниченные токены |
| GET/PATCH | `/me` | auth, собственный профиль |
| GET | `/me/workspaces` | auth, свои членства |
| GET | `W/dashboard` | psychologist, tenant aggregates |
| GET/POST | `W/clients` | psychologist, list/create |
| GET/PATCH | `W/clients/:cid` | psychologist, own client |
| POST | `W/clients/:cid/archive`, `W/clients/:cid/restore` | psychologist |
| GET/POST | `W/clients/:cid/invitations` | psychologist |
| POST | `W/invitations/:id/revoke` | psychologist |
| POST | `/invitations/inspect`, `/invitations/accept` | token flow, minimal response |
| GET/POST | `W/clients/:cid/sessions` | psychologist |
| GET/PATCH | `W/sessions/:sid` | psychologist |
| GET/POST | `W/sessions/:sid/notes` | psychologist |
| PATCH | `W/notes/:nid` | psychologist |
| POST | `W/notes/:nid/archive` | psychologist |
| GET | `W/clients/:cid/timeline` | psychologist, own history |
| GET/POST | `W/templates` | psychologist |
| GET/PATCH | `W/templates/:tid` | psychologist, metadata |
| POST | `W/templates/:tid/versions` | psychologist, new draft |
| PATCH | `W/template-versions/:vid` | psychologist, draft only |
| POST | `W/template-versions/:vid/publish` | psychologist |
| POST | `W/templates/:tid/archive` | psychologist |
| GET/POST | `W/clients/:cid/assignments` | psychologist |
| GET | `W/my/assignments` | client, own only |
| GET | `W/assignments/:aid` | authorized psychologist/client, role-specific DTO |
| PUT | `W/assignments/:aid/draft` | client only, rowVersion |
| POST | `W/assignments/:aid/submit` | client only, atomic/idempotent |
| POST | `W/assignments/:aid/review` | psychologist, accept/return |
| POST | `W/assignments/:aid/cancel` | psychologist, allowed states |
| GET/POST | `W/assignments/:aid/comments` | authorized participants |
| GET | `/notifications` | own only |
| PATCH | `/notifications/:id/read` | own only |
| POST/GET | `/privacy/requests` | own requests |
| GET | `/legal/documents` | applicable public versions |
| POST | `/admin/auth/login`, `/admin/auth/mfa`, `/admin/auth/logout` | isolated admin flow |
| GET | `/admin/dashboard`, `/admin/users`, `/admin/audit`, `/admin/health` | admin MFA |
| POST | `/admin/users/:uid/block`, `/admin/users/:uid/unblock` | admin MFA, reason |
| GET | `/health/live`, `/health/ready` | internal/minimal probe |

### 8.1. Примеры payload (синтетические)

```json
{"displayName":"Demo Client","email":"client@example.test"}
```

POST `W/clients/:cid/assignments`:

```json
{"templateVersionId":"00000000-0000-4000-8000-000000000001","dueAt":"2027-03-20T18:00:00Z","instructions":"Заполните форму"}
```

PUT `W/assignments/:aid/draft`:

```json
{"rowVersion":1,"answers":{"f2":"Вымышленная ситуация","f3":4,"f4":["o1"]}}
```

POST `W/assignments/:aid/review`:

```json
{"decision":"return","comment":"Дополните ответ, пожалуйста","rowVersion":3}
```

До реализации каждого модуля согласовать OpenAPI: точные DTO, ограничения, авторизацию, ошибки, примеры, идемпотентность. Никогда не возвращать `password_hash`, token_hash, MFA secret или private notes в общих DTO. Админские и клиентские DTO строятся отдельными allowlist.

## 9. Security & Privacy by Design

### 9.1. Базовые технические требования

| ID | Требование | Проверка |
|---|---|---|
| SEC-01 | TLS на всех публичных endpoints, HSTS после проверки конфигурации | Конфигурация reverse proxy и тест HTTP redirect |
| SEC-02 | Argon2id, параметры по актуальной рекомендации и нагрузочным тестам; случайные токены с достаточной энтропией | Code review и тесты, отсутствие plaintext secrets |
| SEC-03 | Host-only cookies (`Secure`, `HttpOnly`, подходящий `SameSite`, отдельные имена web/admin), серверная проверка срока и audience; ротация после логина/MFA | E2E, тест отзыва и session fixation |
| SEC-04 | CSRF protection для изменяющих запросов (token + Origin check), CORS allowlist при необходимости | Запрос с чужого origin отклоняется |
| SEC-05 | Zod на границах, параметризованный SQL, body limits, строгие DTO | Негативные API-тесты |
| SEC-06 | XSS: вывод plain text, CSP, запрет пользовательского HTML, безопасная обработка ссылок; отсутствие сторонних скриптов в кабинетах | Security review, тесты на вредоносные строки |
| SEC-07 | Rate limit для auth, приглашений, reset, экспорта и чувствительных операций | Проверка 429, защита от злоупотребления без раскрытия аккаунтов |
| SEC-08 | Tenant isolation, RBAC + ownership, fail closed, RLS/DB-ограничения | Матрица негативных тестов, две независимые организации |
| SEC-09 | MFA администраторов (TOTP или эквивалентный проверенный механизм), безопасные recovery codes, повторная аутентификация для критических операций | Тесты обхода MFA, отзыв доступа |
| SEC-10 | Шифрование хранения/резервных копий; для особо чувствительного содержимого оценить прикладное envelope encryption и отдельное управление ключами | Утверждённый threat model, проверка восстановления и доступа к ключам |
| SEC-11 | Secrets вне Git и клиентских сборок; минимальные привилегии DB/SSH/CI; ротация ключей | Проверка репозитория, конфигурации и ролей |
| SEC-12 | Безопасные логи и аудит: allowlist полей, редактирование cookies, auth headers, запросов и чувствительных строк; никаких request/response body по умолчанию | Проверка логов после тестовых операций |
| SEC-13 | Cache-Control: no-store для чувствительных ответов, отсутствие third-party analytics/session replay в кабинетах | Проверка заголовков и сетевых запросов |
| SEC-14 | Проверка зависимостей, lockfile, обновление уязвимых пакетов, закрытие критических/высоких рисков перед пилотом | CI и отчёт review |
| SEC-15 | Ограничение утечек через токены в URL: Referrer-Policy, отсутствие логирования query string, удаление токена из URL после чтения, короткий TTL | E2E и проверка логов прокси |

Предлагаемые параметры сессий: web idle 30 минут и absolute 24 часа; admin idle 15 минут и absolute 8 часов. Согласовать с UX и ментором; предупреждать об истечении сессии, не обещать сохранение несохранённого текста после отзыва доступа. Не внедрять самодельную криптографию.

### 9.2. Threat model (начальный список)

| Угроза | Пример | Меры |
|---|---|---|
| Broken access control / IDOR | Психолог заменяет ID клиента в запросе | Tenant context, ownership, composite FK, RLS, негативные тесты |
| Privilege escalation | Клиент отправляет role=ADMIN | Allowlist DTO, отдельный admin identity и audience |
| Account takeover | Утечка пароля, перебор, подмена email | Rate limits, Argon2id, MFA для admin, подтверждение email |
| Token replay | Повторное использование приглашения | Hash токена, TTL, атомарное consume |
| XSS/CSRF | Вредоносный текст в задании или запрос с другого сайта | CSP, plain text, CSRF token, Origin check |
| SQL injection | Ввод SQL в фильтр или поле | Параметризация и allowlist identifiers |
| Insider / hosting risk | Доступ разработчика или владельца сервера к БД | Least privilege, аудит, управление ключами, договоры, ревью инфраструктуры |
| Data leakage | Ошибки, письма, метрики, backups, Codex | Data minimization, redaction, запрет реальных данных в dev и AI-инструментах |
| Data loss / ransomware | Сбой сервера или удаление БД | Зашифрованные offsite backups, проверка restore, runbook |
| Concurrency | Два submit или принятия приглашения одновременно | Transactions, уникальные ограничения, locking, idempotency |

Документировать активы, границы доверия, вероятность/влияние, владельца риска, остаточный риск и решение до запуска. Не трактовать данный список как завершённый security audit.

### 9.3. Правовые требования и блокирующие решения

В проекте потенциально обрабатываются сведения о психическом здоровье и иной особо чувствительный контент. Оценить применимость законодательства Молдовы и GDPR в зависимости от юрисдикции оператора, клиентов, психологов и географии обработки. Источники для юридической проверки из обсуждения:

- Национальный центр по защите персональных данных Молдовы: https://datepersonale.md/en/legislation/national-legislation/law/
- Закон №195/2024 «О защите персональных данных» (по ранее обсуждённым сведениям принят 25.07.2024, вступление в силу 23.08.2026; актуальную редакцию и переходные положения проверить у регулятора/юриста): https://datepersonale.md/legea-nr-195-2024-privind-protectia-datelor-cu-caracter-personal-principalele-prevederi-si-noutati-legislative/
- GDPR, официальный текст ЕС: https://eur-lex.europa.eu/eli/reg/2016/679/oj

Это ссылки на первичные источники для последующей проверки, не юридическое заключение. Номера статей национального закона, актуальные сроки уведомления и конкретные обязанности должны быть сверены с действующей редакцией; не переносить автоматически нумерацию статей GDPR в молдавский закон.

До реального пилота необходимо:

- [ ] Определить юридическое лицо/оператора, юрисдикцию, статус психологов, распределение controller/processor по каждому виду обработки.
- [ ] Определить законное основание обычных данных и отдельное условие обработки особых категорий, где применимо; не считать checkbox универсальным разрешением.
- [ ] Подготовить privacy notice, terms, договоры обработки данных и соглашения с поставщиками (где применимо).
- [ ] Составить data inventory: категория данных, цель, доступ, срок хранения, получатели, география, удаление.
- [ ] Оценить сервер ментора, страну размещения, условия администрирования, резервные копии, трансграничные передачи и субподрядчиков.
- [ ] Определить необходимость DPIA/оценки воздействия, DPO и других процедур по применимому праву.
- [ ] Согласовать права субъекта, порядок прекращения отношений психолог–клиент, отзыва доступа, хранения и удаления записей, сроки обработки обращений.
- [ ] Установить порядок реагирования и уведомления об инцидентах с учётом применимого права.
- [ ] Проверить требования к профессиональной тайне и статусу психологической практики; возрастные ограничения.
- [ ] Получить юридическое заключение и независимое security review; закрыть блокирующие риски.

До завершения этих пунктов допускается только демонстрация на синтетических данных, без загрузки реальных записей даже в закрытой тестовой среде. Использование ИИ с чувствительными данными не входит в MVP; в дальнейшем требует отдельной оценки поставщика, правового основания, хранения, трансграничных передач и разрешённого контента.

## 10. Нефункциональные требования

| ID | Требование / проектная цель |
|---|---|
| NFR-01 | Responsive UI от 360 px, основные браузеры актуальных версий; mobile-first кабинет клиента |
| NFR-02 | WCAG 2.2 AA как целевой уровень; ручная и автоматизированная проверка основных сценариев |
| NFR-03 | Ориентир p95 API read <= 500 ms, write <= 1 s при согласованной тестовой нагрузке, без внешней email-доставки; подтвердить на сервере |
| NFR-04 | Начальный нагрузочный профиль для проверки: 20 одновременных активных пользователей, 50 психологов и 1500 карточек с синтетическими данными; не обещание ёмкости |
| NFR-05 | Согласованные RPO/RTO: предварительно RPO <= 24 ч, RTO <= 8 ч для пилота; проверить восстановлением, не заявлять SLA до измерений |
| NFR-06 | Наблюдаемость: latency, error rate, DB pool, disk usage, backup status, uptime; алерты без клинического содержимого |
| NFR-07 | Единая обработка ошибок, request ID, документированные контракты, strict TS, lint, formatting, доступность миграций |
| NFR-08 | Поддерживаемость: небольшие модули, тесты бизнес-правил, ADR, отсутствие циклических зависимостей и скрытых привилегий |
| NFR-09 | Конфигурация на окружение, никаких реальных данных в локальной среде, CI, демо или Storybook |
| NFR-10 | Доступность 99.5% как будущий ориентир, не договорная гарантия MVP; плановые работы и инциденты документируются |

## 11. Инфраструктура и эксплуатация

### 11.1. Окружения

- Development: Docker Compose, локальная PostgreSQL, тестовый SMTP, синтетический seed.
- Staging: отдельные DB, secrets, домены; тестовые данные, ограниченный доступ.
- Production: выделенные credentials и данные, TLS, firewall, защищённый доступ SSH, запрет публичного PostgreSQL, проверенная резервная инфраструктура. До допуска к реальному пилоту production используется только для демонстрации.

Сервер предполагает предоставить ментор. Конкретные CPU/RAM, ОС, страна, политика доступа, стоимость, ответственность, возможность offsite backup, мониторинг и условия размещения пока неизвестны. Нельзя считать сервер готовым к хранению медицинских/психологических данных без проверки. Не использовать production как учебную среду.

### 11.2. CI/CD

Pull request → lint → typecheck → unit/integration → build web/admin/api → migration test → E2E smoke → deploy staging → manual approval → production deploy. Защита main, review критических изменений ментором, миграции отдельным шагом. Версии образов фиксируются; не использовать `latest` в production. Секреты хранятся в защищённом хранилище. Rollback приложения и forward-fix БД описать заранее; не откатывать схему разрушительно без оценки данных.

### 11.3. Резервное копирование и инциденты

Автоматические зашифрованные backups, отдельное место хранения, контроль успешности, периодический restore на изолированное окружение; доступ только по необходимости. Политика retention и удаления копий согласуется юридически. Runbook: обнаружение → изоляция → отзыв сессий/ключей → сохранение необходимых доказательств без распространения содержимого → восстановление → оценка уведомлений → postmortem. Назначить ответственного за инциденты до пилота.

## 12. Тестирование и критерии приёмки

### 12.1. Стратегия

- Unit (Vitest): правила ролей, валидаторы схем/ответов, переходы состояний, сроки токенов, DTO mapping.
- Integration (Supertest + настоящая тестовая PostgreSQL): auth, migrations, repositories, транзакции, RLS, межтенантные FK, блокировки, права, конкурирующие запросы.
- E2E (Playwright): psychologist → invite → client → assignment → submit → review; admin MFA/block; мобильная адаптация, ошибки и повторные попытки.
- Manual: accessibility, threat model, security review, UX с 5–10 психологами на синтетических данных, restore drill.
- Все тесты воспроизводимы без реальной клиентской информации; тестовые токены/пароли не используются в production.

### 12.2. Обязательные негативные сценарии

| ID | Сценарий | Ожидаемый результат |
|---|---|---|
| AT-01 | Психолог A запрашивает client ID психолога B | 404/403, без раскрытия данных |
| AT-02 | Клиент A запрашивает задания клиента B в том же workspace | Отказ без раскрытия |
| AT-03 | Admin запрашивает private note либо submitted answer | Отказ, включая экспорт и search |
| AT-04 | Psychologist запрашивает draft ответа клиента | Отказ или DTO без черновика |
| AT-05 | Клиент подставляет role/owner/workspace в payload | Валидация/отказ, никаких изменений прав |
| AT-06 | Повторное принятие приглашения двумя запросами | Одна связь, второй запрос безопасно отклонён |
| AT-07 | Переиспользование reset/verification token | Отказ |
| AT-08 | Cookie после logout/block/reset | 401, сессия отозвана |
| AT-09 | Admin без MFA или с web cookie | 401/403 |
| AT-10 | SQL/XSS payload в задании и фильтре | Не исполняется, не обходит авторизацию |
| AT-11 | Cross-origin POST без корректного CSRF | Отказ |
| AT-12 | Изменение опубликованного шаблона | Старые задания неизменны |
| AT-13 | Submit с неизвестным полем или отсутствующим обязательным ответом | 422 |
| AT-14 | Повторный submit, конфликт версий | Нет дублей; 409 или тот же результат |
| AT-15 | Tenant context не задан или соединение возвращено в pool | Нет утечки другого tenant |
| AT-16 | Архивный клиент получает новое задание | Отказ |
| AT-17 | Проверка логов и email после тестовых операций | Нет текста заметок/ответов и auth secrets |
| AT-18 | Восстановление из backup | Рабочая схема/данные, контроль доступа сохранён |
| AT-19 | Logout или смена workspace в SPA | Кеш предыдущего пользователя/tenant очищен |
| AT-20 | Прямой доступ к admin API через основной host | Отказ |

### 12.3. Definition of Done для задачи

- [ ] Требование и acceptance criteria понятны.
- [ ] Код, миграции, OpenAPI и документация обновлены при необходимости.
- [ ] Unit/integration tests покрывают успешный и запрещённый сценарии.
- [ ] Проверены ошибки, loading/empty states, мобильный UX (если применимо).
- [ ] Нет реальных данных, секретов, лишнего логирования; проверены границы tenant.
- [ ] CI проходит, PR reviewed; критическая auth/security логика проверена ментором.
- [ ] Изменение доступно на staging и проверено на синтетических данных.

## 13. План реализации и трудозатраты

Оценка на 07.12.2026, исходя из личного календаря (без подписных календарей), самостоятельной разработки и помощи ментора без гарантированных часов реализации. Цель — около 18 ч/нед., допустимо 15–20 в зависимости от нагрузки. Это ориентир, не обещание. Поиск работы и дальнейшее трудоустройство могут сдвинуть даты.

| Этап | Результат | Оценка, ч | Ориентир |
|---|---|---:|---|
| 0. Discovery | Интервью, scope, PRD, гипотезы | 15–20 | 20.12.2026 |
| 1. Architecture | C4, ERD, threat model, repo, CI, UI foundation, admin skeleton | 20–30 | 31.12.2026 |
| 2. Auth & RBAC | Регистрация, login, email, cookies, workspace, MFA, access tests | 35–45 | 24.01.2027 |
| 3. Psychologist | Клиенты, сессии, заметки, приглашения | 40–50 | 14.02.2027 |
| 4. Client | Активация, кабинеты, базовая форма и маршрут задания | 25–35 | 28.02.2027 |
| 5. Assignment Engine | Конструктор, версии, draft, submit, review, comments | 45–60 | 21.03.2027 |
| 6. Admin & notifications | Минимальная админка, блокировки, аудит, уведомления | 25–35 | 04.04.2027 |
| 7. QA & security | Integration/E2E, isolation, fixes, review | 50–70 | 23.04.2027 |
| 8. Deploy & demo | Staging, backup/restore, документация, презентация | 25–35 | 30.04.2027 |
| **Итого** | **Базовая инженерная оценка** | **280–380** | |

Сумма диапазонов по задачам составляет 280–380 часов. При среднем объёме 330 ч и резерве 15% получается около 380 ч, или примерно 21–22 недели при 18 ч/нед. Поэтому конец апреля — целевой срок с небольшим риском; май — резерв. Время внешнего юридического аудита, security review, ожидания инфраструктуры и исправления серьёзных замечаний не гарантировано этой оценкой. Даты этапов — ориентиры, перераспределять по фактической скорости, не сокращая безопасность.

### 13.1. Контрольные точки

| Milestone | Срок | Условие завершения |
|---|---|---|
| Product & Architecture baseline | Декабрь 2026 | Согласованный scope, ERD, C4, access matrix, threat model |
| Alpha | Конец февраля / 01.03.2027 (около 3 месяцев) | Регистрация, роли, карточки, заметки, приглашение и простой сценарий задания на синтетических данных |
| Functional MVP Demo | 30.04.2027 (4–5 месяцев) | Сквозной сценарий, три роли, конструктор, комментарии, минимальная admin SPA, деплой и тесты |
| Buffer | 31.05.2027 | Исправления, дополнительное ревью и подготовка пилота |
| Closed Beta | Июнь 2027 (ориентир около 6 месяцев) | Только после юридического и security gate; при невыполнении — перенос |

Демонстрировать психологам работающий инкремент каждые две недели. Каждую неделю пересматривать scope и фактические часы. Если срок выходит за резерв, сначала убрать SHOULD (таблица форм, расширенная аналитика, тарифы, Storybook и др.), а не авторизацию, изоляцию и тесты безопасности.

## 14. Backlog для запуска разработки

| Epic | Первые задачи (в порядке зависимостей) |
|---|---|
| E00 Product | Интервью без сбора реальных данных; определить сегмент, workflow, согласовать scope |
| E01 Foundation | Инициализировать pnpm monorepo, apps/web, apps/admin, apps/api; TS/lint/test/CI; Docker Compose с PG; `.env.example`; health endpoint |
| E02 DB | ADR no ORM, миграции users/workspaces/members/auth, connection pool, тестовые fixtures, DB permissions |
| E03 Auth | Register + email verify + workspace transaction; login/logout; reset; current user; middleware; admin MFA; CSRF; auth tests |
| E04 Psychologist | CRUD карточек, archive, invites, sessions/notes, timeline; ownership и tenant negative tests |
| E05 Client | Accept invitation, собственный кабинет, доступ к заданию, адаптивный UI |
| E06 Forms | Template schema, CRUD drafts, publish version, preview, dynamic rendering, answer validation |
| E07 Assignments | Assign, save draft, submit, review/return, comments, notifications, state machine tests |
| E08 Admin | Metadata dashboard, accounts, block/unblock, audit, health; isolated cookies and DB roles |
| E09 Privacy/QA | Privacy process, retention/exports, security tests, review, backup restore, performance and accessibility |
| E10 Demo | Deploy demo, synthetic demo accounts, user guide, feedback, decisions for pilot |

Не давать агенту Codex задачу реализовать всё ТЗ одним запросом. Для каждой задачи предоставить ID, границы модуля, актуальные ADR, API/schema, acceptance criteria, требование тестов, запрет самовольного изменения архитектуры и чувствительных данных. PR небольшими инкрементами; AI-генерируемые изменения проверяются человеком. Не передавать агентам секреты, production dumps или реальные записи клиентов.

## 15. Бизнес-модель и развитие после MVP

Гипотеза Freemium: бесплатный доступ клиента; психолог платит подписку. Предварительные ориентиры Free €0 (до 3 активных клиентов), Pro €15/мес. (до 30), Expert €29/мес. (расширения, лимит TBD). Это не утверждённый прайс. На демо использовать бесплатный пилот и ручное назначение статусов/лимитов при необходимости; интеграция платежей после validation. Базовые меры безопасности и законные права пользователей не зависят от тарифа. Права и лимиты проверяются сервером; понижение тарифа не должно уничтожать данные.

Будущее развитие: PDF-to-Interactive с проверкой психологом, Session Brief, личный дневник с выборочным sharing, программы заданий, расширенная библиотека, чат/уведомления, календарь и при подтверждённом спросе — дополнительные интеграции. Для каждого нового AI/коммуникационного модуля — отдельный privacy/security review и оценка клинических рисков. Не обещать уникальность без исследования рынка.

## 16. Открытые вопросы для согласования с ментором

| Вопрос | Предварительное решение / статус |
|---|---|
| Название, домен, товарный знак | Рабочее название; доступность не проверялась |
| Юрисдикция и юридическое лицо | TBD, до реального пилота |
| География первых пользователей | Русскоязычный сегмент как гипотеза; уточнить на CustDev |
| Квалификация психологов | TBD, не заявлять верификацию без процедуры |
| Возраст клиентов | 18+ как предлагаемое ограничение MVP |
| Несколько психологов у клиента | Модель данных допускает, UI/поддержку решить до разработки приглашений |
| Ведение истории записей/удаление | Юрист + психологи: сроки, правовые основания, права доступа |
| Шифрование полей и ключи | Security design с ментором; оценить компромисс с поиском, backup, RLS |
| Сервер ментора | Ресурсы, дата доступности, страна, администрирование, SLA/ответственность TBD |
| Email/MFA provider | Выбрать после проверки конфиденциальности и стоимости |
| Cookie/reverse proxy topology | Same-origin вариант предложен; утвердить с ментором |
| RLS | Подход и тесты согласовать до разработки tenant-модулей |
| Набор полей конструктора | Проверить с психологами; сложные таблицы SHOULD |
| Политика уведомлений | Нейтральные сообщения; частота и настройки TBD |
| Сроки хранения, экспорт, удаление | Блокирующий юридический вопрос |
| Стоимость и монетизация | Гипотеза, без платежной системы в MVP |
| Вклад ментора | Review и инфраструктура; часы разработки не предполагаются |

## 17. Итоговые критерии готовности

### Demo MVP — можно представить психологам

- [ ] Доступны web и admin приложения, Backend, PostgreSQL, миграции и тестовый seed.
- [ ] Работает регистрация психолога, создание workspace, карточки клиента, приглашение, вход клиента.
- [ ] Работают приватные заметки, история сессий и основные поля конструктора.
- [ ] Психолог назначает задание; клиент сохраняет черновик, отправляет; психолог проверяет и комментирует.
- [ ] Выполнены ключевые тесты RBAC/tenant isolation; админка не получает клинический контент.
- [ ] Два отдельных admin аккаунта с MFA, аудит, блокировка и отзыв сессий.
- [ ] Основной workflow работает с мобильного, есть обработка ошибок и документация.
- [ ] Демо развёрнуто на синтетических данных; нет подключения реальных клиентов.

### Real-user pilot — отдельный release gate

- [ ] Проверены юридические основания, договоры, география и хранение данных, права субъектов.
- [ ] Пройден независимый security review, закрыты блокирующие замечания; согласован остаточный риск.
- [ ] Проверены ключи, MFA, мониторинг, backup/restore, incident response, ограничение доступа инфраструктурных администраторов.
- [ ] Утверждены privacy notice, terms, retention policy и порядок запросов субъектов.
- [ ] Есть добровольные участники пилота, инструкция и канал поддержки; назначен ответственный за эксплуатацию.
- [ ] Владелец продукта и ментор подписали решение о запуске с учётом юридического заключения.

**Принцип проекта:** минимизируем сложность и scope, но не безопасность. MVP — инструмент проверки ценности продукта; он не является разрешением на обработку чувствительных данных без необходимых проверок.
