# Регистрация и вход клиента checkpoints

**Spec tier:** buildable
**Serves:** `Владелец-оператор`
**Status:** ready-to-develop
**Success metric:** n/a - бизнес-рамки checkpoints и KPI нет (CP-1); техническая мера: у каждого вошедшего в `cpfe` есть строка `customer` и запись входа.

## Purpose

`cpbe` знает каждого пользователя checkpoints как строку `customer` в базе `cp` и ведёт учёт регистраций и входов. Источник - три Auth0 Actions, которые вызывают вебхуки `cpbe` (ADR-031 п. 33). Email проверяется до регистрации; без ответа `cpbe` никто не входит.

## Clarifications

### Session 2026-12-06

- Q: Граница спеки? -> A: внутри - вебхуки `cpbe` для трёх Actions, таблицы `customer`, `customer_access_event`, `email_blocklist`, код Actions в репозитории; снаружи - экран просмотра учёта, неудачные попытки и выходы, проверка токена остальными запросами `cpbe` (CPAUTH-1), права, профиль (human, владелец; граница перенесена с прежней формулировки «учёт входов» на «регистрация и вход клиента» после перезапуска схемы владельцем).
- Q: Что хранить о событии? -> A: тип, `sub`, email, время, способ входа (подключение Auth0), IP, User-Agent (human).
- Q: Сколько хранить события? -> A: 365 дней (human).
- Q: Как защищены вебхуки? -> A: общий секрет в заголовке `Authorization: Bearer`, иначе 401 (human).
- Q: Что делает Action, если `cpbe` недоступен? -> A: вход и регистрация запрещены, строки нет (human, владелец 2026-12-06: «cpbe недоступен - вход не проходит»; прежний ответ «пропускать вход» отменён). Ожидание ответа - не больше 2 с (human).
- Q: Где код Actions? -> A: `deploy/auth0/actions/`, выкатывает агент через Auth0 MCP (human).
- Q: Когда появляется строка `customer`? -> A: `pre-user-registration` заводит её в состоянии `pending`, `post-user-registration` завершает (human, владелец). `post-login` завершает, если `post-user-registration` не дошёл (assumed: Auth0 не гарантирует доставку `post-user-registration`).
- Q: Собирать имя? -> A: нет, остаёмся на бесплатном плане Auth0; имя и фото, которые отдаёт Google, тоже не храним (human, владелец 2026-12-06, 2026-12-07; ADR-031 п. 34).
- Q: Вход через Google и другие соцподключения? -> A: остаётся; `post-login` проверяет email и заводит `customer`, отказ - вход запрещён (human, ADR-031 п. 33).
- Q: Что проверяет `cpbe` в email? -> A: формат, длина не больше 254, не занят другим `customer`, адрес и домен не в стоп-списке `email_blocklist` (пустой при запуске, ведёт владелец) (human).
- Q: Формат `schema_version` событий (ADR-020 п. 15)? -> A: целое на subject, с 1; растёт, только когда поле payload удалено, переименовано или сменило тип; новое поле версию не меняет (human, владелец).
- Q: Мониторинг размера outbox `app.deo` (ADR-020 п. 15)? -> A: отложен в бэклог одной строкой вместе с уборкой `deo` (human, владелец; триггер пересмотра - ADR-021).
- Q: Срок жизни `pending`? -> A: 24 часа (assumed).
- Q: Язык сообщений об отказе? -> A: русский (assumed: владелец пишет по-русски, персон checkpoints нет).
- Q: Вход со сменённым email, под которым есть чужая `pending`? -> A: вход проходит, `pending` удаляется (Algorithms п. 5) (human, владелец 2026-12-07).
- Q: Когда удаляются устаревшие строки? -> A: при каждом принятом вызове `POST /api/auth0/login`, в его транзакции (assumed: без планировщика и новой зависимости).
- Q: Чей `cpbe` вызывают Actions при входе через `cpfe-local`? -> A: никакого: для client id `cpfe-local` Actions не вызывают `cpbe` - регистрация и вход проходят без проверки, email в токен кладётся; такой аккаунт проверяется при первом входе через `cpfe-prod` (Algorithms п. 4.3) (human, владелец).
- Q: Какие адреса принимаем? -> A: формат проверяет Auth0; `cpbe` - только простое правило: без пробельных символов, ровно один `@`, непустая локальная часть, в домене есть `.` и нет пустых меток, длина <= 254 после `trim` и нижнего регистра; кириллица, IDN и punycode проходят; нарушение - 422 `CUSTOMER.EMAIL_INVALID` с текстом для пользователя (human, владелец 2026-12-07).
- Q: post-login на обновлении токена? -> A: cpbe не вызывается, только claim; учёт - по настоящим входам; защита данных от токенов неактивного клиента - CPAUTH-1 (human, владелец 2026-12-07).
- Q: Как `cpbe` узнаёт, кто вызывает tRPC (CPAUTH-1)? -> A: сервер `cpfe` шлёт access token Auth0 в `Authorization: Bearer`; `cpbe` проверяет его библиотекой `jose` (RS256 по ключам тенанта, `iss`, `aud` = API `https://cp.malinina.ca/api`, `exp`) и ищет `active` клиента по `sub`; нет токена, токен недействителен или клиента нет - гость (human, владелец 2026-12-20, ADR-031 п. 31).
- Q: Неподтверждённый email занят, входит подтверждённый владелец? -> A: подтверждённый вытесняет: клиент с email_verified = false удаляется вместе с учётом, его следующий вход - EMAIL_TAKEN (human, владелец 2026-12-07).

## Scope

- Модуль `customer` в `cpbe` (`apps/cpbe/src/customer/`): три вебхука, проверка email, состояния `customer`, учёт событий, чистка устаревшего.
- Таблицы `customer`, `customer_access_event`, `email_blocklist` в базе `cp`.
- Код трёх Actions в `deploy/auth0/actions/` и их секреты.
- Запрос access token с API `https://cp.malinina.ca/api` и claim email в нём (выдаёт `post-login`).
- Кто вызывает tRPC `cpbe`: проверка access token и клиент по `sub` - контекст каждой процедуры (Interface contracts, «Личность в tRPC»).

## Out of scope

- Экран или API просмотра учёта: смотрит владелец в базе `cp` или Grafana.
- Неудачные попытки входа, выходы, сброс пароля - их видит только журнал Auth0.
- Какие процедуры пускают гостя и какие роли нужны - спека модуля, которому принадлежит процедура (`spot-lifecycle`, Trust boundaries).
- Права и модель доступа к данным checkpoints - CP-1 (ADR-031 п. 25, 32).
- Имя, профиль, связывание двух аккаунтов Auth0 с одним email.
- Интерфейс для ведения `email_blocklist`: владелец пишет строки SQL-командой.

## Core concepts

- **Клиент (`customer`)** - пользователь checkpoints, известный `cpbe`. Состояния: `pending` (email одобрен, аккаунта в Auth0 ещё нет), `active` (аккаунт есть, известен `sub`).
- **`sub`** - id пользователя Auth0 (`auth0|...`, `google-oauth2|...`), постоянный ключ клиента.
- **Событие доступа** - регистрация (`registration`) или вход (`login`), принятое от Action.
- **Стоп-список** - адреса и домены, которым регистрация запрещена.
- Классификация модуля (PRG-1): `domain-rich` - переходы состояний, уникальность email, правила стоп-списка и правило завершения не сводятся к записи и чтению.

## Data contracts

Таблица `customer`:

| Колонка | Тип | Ограничения | Смысл |
|---|---|---|---|
| `id` | `uuid` | PK | id клиента, генерирует `cpbe` |
| `email` | `text` | NOT NULL, UNIQUE, `char_length <= 254` | email в нижнем регистре без пробелов по краям |
| `status` | `text` | NOT NULL, `IN ('pending','active')` | состояние |
| `auth0_user_id` | `text` | UNIQUE, NULL только при `pending` | `sub` |
| `email_verified` | `boolean` | NOT NULL, default `false` | из Auth0 на последнем входе |
| `created_at` | `timestamptz` | NOT NULL | заведён (`pending` или сразу `active`) |
| `activated_at` | `timestamptz` | NULL только при `pending` | стал `active` |
| `updated_at` | `timestamptz` | NOT NULL | последнее изменение |
| `version` | `bigint` | NOT NULL | версия агрегата, которую несут его события (ADR-020 п. 7, 8); запись проверяет её |

CHECK: `(status = 'pending') = (auth0_user_id IS NULL)` и `(status = 'pending') = (activated_at IS NULL)`. Частичный индекс `created_at` для `status = 'pending'` - под чистку (п. 6).

Таблица `customer_access_event`:

| Колонка | Тип | Ограничения | Смысл |
|---|---|---|---|
| `event_id` | `uuid` | PK | id события от Action; ключ идемпотентности |
| `customer_id` | `uuid` | NOT NULL, FK -> `customer.id`, индекс | клиент |
| `kind` | `text` | NOT NULL, `IN ('registration','login')` | тип |
| `auth0_user_id` | `text` | NOT NULL | `sub` на момент события |
| `email` | `text` | NOT NULL | email на момент события |
| `connection` | `text` | NOT NULL | подключение Auth0: `Username-Password-Authentication`, `google-oauth2`, ... |
| `ip` | `inet` | NULL | IP пользователя по Auth0 |
| `user_agent` | `text` | NULL, `char_length <= 512` | User-Agent, обрезан до 512 |
| `occurred_at` | `timestamptz` | NOT NULL, индекс | время события по Action |
| `received_at` | `timestamptz` | NOT NULL | время приёма `cpbe` |

Таблица `email_blocklist`:

| Колонка | Тип | Ограничения | Смысл |
|---|---|---|---|
| `value` | `text` | PK, нижний регистр (CHECK `value = lower(value)`) | адрес (`a@b.c`) или домен (`b.c`) |
| `kind` | `text` | NOT NULL, `IN ('address','domain')` | что запрещено |
| `created_at` | `timestamptz` | NOT NULL | добавлено |

События в outbox `app.deo` (ADR-020, ADR-021 п. 5), `schema_version` = 1:

| Subject | Когда | Payload сверх `aggregate_id`, `version` |
|---|---|---|
| `CUSTOMER.CREATED.STATE`, `CUSTOMER.UPDATED.STATE`, `CUSTOMER.DELETED.STATE` | каждая транзакция с изменением клиента | `changed`, `state`: `id`, `email`, `status`, `auth0UserId`, `emailVerified`, `createdAt`, `activatedAt` |
| `CUSTOMER.UPDATED.ACTIVATED` (`CUSTOMER.CREATED.ACTIVATED` - если клиент создан сразу `active`) | клиент стал `active` | `auth0UserId`, `connection`, `occurredAt` |
| `CUSTOMER.UPDATED.LOGGED_IN` (`CUSTOMER.CREATED.LOGGED_IN` - если вход создал клиента, ADR-020 п. 12) | принят вход | `eventId`, `connection`, `occurredAt` |
| `CUSTOMER.DELETED.DISPLACED` | клиент вытеснен подтверждённым владельцем email (п. 10) | `byAuth0UserId` - `sub` вытеснившего; email нет |

IP и User-Agent в события не попадают: они только в `customer_access_event`.

Коды ошибок (ERR-1): `CUSTOMER.EMAIL_INVALID`, `CUSTOMER.EMAIL_TAKEN`, `CUSTOMER.EMAIL_BLOCKED`.

## Interface contracts

Три контроллера Nest (`.controller`, ADP-2) под префиксом `/api` (ADR-026 п. 26, ADR-027 п. 2), снаружи `https://cp.malinina.ca/api/auth0/...`. Не tRPC: вызывает Auth0, не `cpfe` (ADR-012 - канал FE-BE). Для всех трёх:

- `POST`, `Content-Type: application/json`, тело строгое (лишние ключи - 400);
- `Authorization: Bearer <CPBE_AUTH0_HOOK_SECRET>`, сравнение за постоянное время; проверка до разбора тела;
- 204 - принято, тела нет; 422 - бизнес-отказ, тело `{ "errorCode": "<код>", "message": "<текст для пользователя>" }`;
- 400 - тело `{ "errorCode": "VALIDATION", "errors": [{ "path": "...", "message": "..." }] }`, все ошибки сразу (ADP-8);
- тело не JSON отклоняет разборщик тела платформы до маршрута, а значит до проверки секрета: 400 в форме Nest `{ "statusCode": 400, "error": "Bad Request", "message": "..." }`; Actions такого тела не шлют;
- `ip` - IPv4, IPv6 или `null`, иное - 400; email обрезается по краям, формат проверяет не DTO, а п. 2.1 (422).

`POST /api/auth0/pre-registration` - из `pre-user-registration`:

```json
{ "eventId": "uuid", "email": "string 1..254 без пробельных символов", "connection": "string 1..128", "ip": "string|null", "userAgent": "string|null" }
```

Проверяет email (Algorithms п. 1-2), заводит или обновляет `customer` `pending` (п. 3). Событие не пишет.

`POST /api/auth0/registration` - из `post-user-registration`:

```json
{ "eventId": "uuid", "auth0UserId": "string 1..255", "email": "string 1..254 без пробельных символов", "connection": "string 1..128", "occurredAt": "ISO 8601" }
```

Завершает клиента (п. 4) и пишет событие `registration`. Повтор с тем же `eventId` - 204 без изменений.

`POST /api/auth0/login` - из `post-login`:

```json
{ "eventId": "uuid", "auth0UserId": "string 1..255", "email": "string 1..254", "emailVerified": true, "connection": "string 1..128", "ip": "string|null", "userAgent": "string|null", "occurredAt": "ISO 8601" }
```

Завершает клиента, если нужно (п. 4), обновляет `email` и `email_verified` (п. 5), пишет событие `login`, чистит устаревшее (п. 6). Повтор с тем же `eventId` - 204 без изменений.

| Endpoint | Status | errorCode | Message / condition |
|---|---|---|---|
| все три | 401 | `UNAUTHORIZED` | нет заголовка, не `Bearer`, неверный секрет; ничего не записано |
| все три | 400 | `VALIDATION` | лишний или недостающий ключ, тип, длина, `eventId` не uuid, `occurredAt` не ISO 8601, `ip` не IP-адрес, email пуст, длиннее 254 или с пробельным символом внутри (тело не JSON - 400 платформы, см. выше) |
| `pre-registration`, `registration`, `login` | 422 | `CUSTOMER.EMAIL_INVALID` | «Некорректный email.» - email не проходит простое правило п. 2.1 |
| `pre-registration`, `registration`, `login` | 422 | `CUSTOMER.EMAIL_TAKEN` | «Этот email уже зарегистрирован.» - email у другого `active` клиента |
| `pre-registration`, `registration`, `login` | 422 | `CUSTOMER.EMAIL_BLOCKED` | «Регистрация с этим email недоступна.» - адрес или домен в `email_blocklist` |
| все три | 500 | `INTERNAL` | сбой базы или неизвестная ошибка; транзакция откатана; в лог - `CUSTOMER.WEBHOOK_FAILED`, вид ошибки и SQLSTATE, без текста ошибки (ERR-6) |

Actions (`deploy/auth0/actions/`, Node 22, секреты Action `CPBE_URL` = `https://cp.malinina.ca`, `CPBE_AUTH0_HOOK_SECRET`):

| Action | Trigger | Вызов | 204 | 422 | 401, 400, 5xx, нет ответа за 2 с |
|---|---|---|---|---|---|
| `cp-pre-registration.js` | `pre-user-registration` | `/api/auth0/pre-registration` | ничего | `api.validation.error("invalid_payload", message)` | `api.validation.error("invalid_payload", "Регистрация сейчас недоступна, попробуйте позже.")` |
| `cp-registration.js` | `post-user-registration` | `/api/auth0/registration` | ничего | ничего (решит `post-login`) | ничего (решит `post-login`) |
| `cp-login.js` | `post-login`, интерактивный вход | `/api/auth0/login` | `api.accessToken.setCustomClaim("https://cp.malinina.ca/email", email)` | `api.access.deny(message)` | `api.access.deny("Вход сейчас недоступен, попробуйте позже.")` |

`cp-login.js` при обновлении токена (`event.transaction?.protocol === 'oauth2-refresh-token'`) `cpbe` не вызывает и только кладёт claim email: это не вход.

Перед вызовом каждый Action сравнивает `event.client?.client_id` с секретом Action `CPFE_LOCAL_CLIENT_ID`: совпало - `cpbe` не вызывается, Action ведёт себя как при 204 (`cp-login.js` кладёт claim email). Нет `event.client` - вызов идёт.

### Личность в tRPC

| Заголовок `Authorization` | Ответ `IdentifyCustomer` | `actorId` в контексте |
|---|---|---|
| нет или не `Bearer <token>` | не вызывается | `null` |
| подпись, `iss`, `aud` или `exp` не проходят, нет `sub` | `null` | `null` |
| токен действителен, `customer` с этим `auth0_user_id` нет или он `pending` | `null` | `null` |
| токен действителен, `customer` `active` | его `id` | `id` |

Ключи тенанта (`https://{AUTH0_DOMAIN}/.well-known/jwks.json`) `jose` кэширует и перечитывает при новом `kid`. Ключи недоступны - исключение, запрос получает 500, а не роль гостя. Поиск клиента - чтение без блокировки строки.

`eventId` - `crypto.randomUUID()` в начале выполнения Action, один на попытку. Секрет `cpbe`: `CPBE_AUTH0_HOOK_SECRET` в `apps/cpbe/.env.production` -> sealed secret `cpbe-secrets` (ADR-028).

## Algorithms & rules

1. Нормализация: `email.trim().toLowerCase()`. Все сравнения и запись - по нормализованному.
2. Проверка email, по порядку, первая неудача - ответ:
   1. простое правило (`Email`, VAL-3): без пробельных символов, ровно один `@`, непустая локальная часть, в домене есть `.` и нет пустых меток, длина <= 254 после п. 1; иначе `CUSTOMER.EMAIL_INVALID`. Полный формат проверяет Auth0; кириллица, IDN и punycode проходят;
   2. в `email_blocklist` есть `('address', email)` или `('domain', <часть после @>)` - `CUSTOMER.EMAIL_BLOCKED`; домен совпадает целиком, поддомены не покрываются;
   3. есть `customer` с этим email в `active` и другим `auth0_user_id` (для `pre-registration` - любой `active`) - `CUSTOMER.EMAIL_TAKEN`; исключение - `login` с `emailVerified = true`, а у держателя `email_verified = false`: держатель вытесняется (п. 10).
3. `pre-registration`, в одной транзакции: advisory-блокировка транзакции по email (порядок блокировок - п. 9) (`pg_advisory_xact_lock`), чтение строки `FOR UPDATE`, п. 2, затем новая строка `pending` или у существующей `pending` новые `created_at`, `updated_at`. Два вызова с одним email идут друг за другом: второй находит строку первого.
4. Завершение (`registration`, `login`), в одной транзакции, после блокировок п. 9 (аккаунт, затем email - пришедший и текущий у клиента), с блокировкой строк:
   1. есть `active` с этим `auth0_user_id` - завершать нечего;
   2. иначе есть `pending` с этим email - перевести в `active`: `auth0_user_id`, `activated_at = now()`; записать событие `registration` (если вызов - `login`, `eventId` события `registration` - новый uuid);
   3. иначе (соцвход, или `pending` истёк) - п. 2, затем `INSERT` сразу `active` и событие `registration`.
5. `login`, после п. 4: если `customer.email` отличается от пришедшего - п. 2.3 для нового email (стоп-список не проверяется), затем обновить; `pending` с новым email удаляется в той же транзакции (его регистрация закончилась бы `CUSTOMER.EMAIL_TAKEN`); `email_verified` = пришедшему.
6. `login`, в той же транзакции: удалить `customer_access_event` с `occurred_at < now() - interval '365 days'` и `customer` в `pending` с `created_at < now() - interval '24 hours'`; за один вход - не больше 100 `pending`, самые старые первыми; строку `pending`, заблокированную другой транзакцией, чистка пропускает (`SKIP LOCKED`). Остаток уберут следующие входы: волна спам-регистраций не выводит вход за 2 с Action.
7. Идемпотентность: `event_id` уже есть - ответ 204, ни одна строка не меняется (проверка до п. 4, под блокировкой `event_id`: два одновременных вызова с одним `event_id` - оба 204, одно событие).
8. Отказ 422 не пишет ничего; 500 откатывает транзакцию целиком.
9. Порядок блокировок транзакции (advisory, до чтения строк): `event_id`, затем `auth0_user_id`, затем все задействованные email по возрастанию; строки читаются `FOR UPDATE` только после; вытеснение (п. 10) идёт под той же блокировкой email. Один порядок у всех команд - два входа, меняющие email друг на друга, не ждут друг друга по кругу.
10. Вытеснение, только `login`, до п. 4: email занят `active` клиентом другого `auth0_user_id` с `email_verified = false`, а вход несёт `emailVerified = true` - держатель удаляется в той же транзакции вместе со своими `customer_access_event` (`CUSTOMER.DELETED.STATE`, `CUSTOMER.DELETED.DISPLACED`), затем вход идёт как обычно (п. 4, 5). Держатель с подтверждённым email или вход без подтверждения - `CUSTOMER.EMAIL_TAKEN`. Следующий вход вытесненного: его `sub` клиента не имеет, email у подтверждённого - `CUSTOMER.EMAIL_TAKEN`. `registration` не вытесняет: `emailVerified` в нём нет.

## State machine

| From | To | Trigger | Guard |
|---|---|---|---|
| - | `pending` | `pre-registration` | email прошёл п. 2 |
| `pending` | `pending` | `pre-registration` повторно | email прошёл п. 2; `created_at` освежён |
| `pending` | `active` | `registration` или `login` | `pending` с этим email |
| - | `active` | `registration` или `login` | нет `pending`, email прошёл п. 2 |
| `pending` | удалён | `login` любого клиента | `created_at` старше 24 часов |
| `pending` | удалён | `login` клиента, сменившего email на этот | у `active` клиента новый email из Auth0 (п. 5) |
| `active` | удалён | `login` другого аккаунта с этим email, `emailVerified = true` | у клиента `email_verified = false` (п. 10) |

`active` удаляется только вытеснением (п. 10).

## Requirements

### Регистрация

- `cpbe` MUST отказать в регистрации, если email не прошёл п. 2; аккаунт в Auth0 тогда не создаётся.
- `cpbe` MUST завести `customer` `pending` до создания аккаунта в Auth0.
- Действие `pre-user-registration` MUST запретить регистрацию, если `cpbe` не ответил 204 за 2 с.

### Вход

- Действие `post-login` MUST запретить вход, если `cpbe` не ответил 204 за 2 с.
- `cpbe` MUST записать ровно одно событие `login` на каждый принятый интерактивный вход; обновление токена `cpbe` не вызывает.
- `cpbe` MUST завершить клиента на входе, если `post-user-registration` не дошёл.
- Access token MUST нести claim `https://cp.malinina.ca/email`, когда `cpfe` запрашивает audience `https://cp.malinina.ca/api`.

### Хранение и защита

- Вебхуки MUST отвечать 401 и ничего не писать без верного секрета.
- `cpbe` MUST NOT хранить события старше 365 дней после ближайшего принятого входа.
- Секрет MUST NOT попадать в репозиторий, логи и тело ответа.

## Invariants

- Один email - не больше одного `customer` (UNIQUE `email`).
- `active` тогда и только тогда, когда есть `auth0_user_id` и `activated_at`.
- Один `event_id` - не больше одной строки `customer_access_event`.
- Каждое событие ссылается на существующего `customer`.
- Строки нет - вход не выдан: `post-login` выдаёт токен только после 204.

## Config & flags

| Flag | Effect |
|---|---|
| `CPBE_AUTH0_HOOK_SECRET` (`cpbe`, sealed) | секрет вебхуков; пустой - `cpbe` не стартует |
| `CPBE_URL`, `CPBE_AUTH0_HOOK_SECRET` (секреты Action) | куда и с чем ходят Actions |
| `CPFE_LOCAL_CLIENT_ID` (секрет Action) | client id `cpfe-local`: для него `cpbe` не вызывается |
| API Auth0 `https://cp.malinina.ca/api` | audience access token, в котором `post-login` пишет email |
| `AUTH0_DOMAIN`, `AUTH0_AUDIENCE` (`cpbe`, `env` в `deploy/apps/cpbe/values.yaml`) | чьи токены и для какого API `cpbe` принимает; без них `cpbe` не стартует, домен - имя хоста без схемы |

## Edge cases

- Два `pre-registration` с одним email одновременно - одна строка `pending` (advisory-блокировка по email, п. 3; UNIQUE `email`); Auth0 создаёт один аккаунт.
- Пользователь бросил регистрацию после `pre-registration` - `pending` удаляется через 24 часа.
- Email из `pending` внесли в стоп-список - завершение в п. 4.2 стоп-список не проверяет: email уже одобрен; следующая регистрация с ним - отказ.
- Аккаунт по паролю и аккаунт Google с одним email - если email первого не подтверждён, а вход второго несёт подтверждённый, первый вытесняется (п. 10); иначе второй получает `CUSTOMER.EMAIL_TAKEN`, вход запрещён (связывание аккаунтов вне спеки).
- Отклонённый соцвход - аккаунт в Auth0 остаётся, но не входит (ADR-031, минусы).
- Сменился email в Auth0 - `login` обновляет `customer.email`, если новый не занят другим `active`; `pending` с этим email удаляется (п. 5).
- `post-user-registration` пришёл после первого `login` - п. 4.1, 204; событие `registration` уже записано входом.
- `userAgent` длиннее 512 - обрезается, не 400.
- Два клиента с подтверждёнными email одновременно входят, меняя email друг на друга - блокировки в одном порядке (п. 9): оба получают `CUSTOMER.EMAIL_TAKEN`, ничего не меняется, 500 нет.
- `cpbe` записал вход, а Action уже вышел по 2 с - Auth0 запрещает вход, а строка `login` и событие в outbox остаются (assumed: редкий случай медленного ответа; учёт тогда показывает вход, которого пользователь не получил).
- Регистрация через `cpfe-local` - без `pending` и без проверки; если `post-user-registration` не несёт `event.client`, он вызывает `cpbe`, и клиент заводится по п. 4.3 с проверкой email; иначе - при первом входе через `cpfe-prod`.

## Trust boundaries

- Вызывает только Auth0 по секрету; секрет - общий для трёх вебхуков, хранится в секретах Action и sealed secret `cpbe-secrets`. Смена секрета - в обоих местах.
- Тело от Auth0 проверяется request DTO (VAL-1); `sub`, email, IP, User-Agent - данные пользователя, не попадают в метаданные ошибок и логи (ERR-6).
- Злоупотребление: перебор email на `pre-registration` закрыт секретом; спам-регистрации - стоп-список; поток регистраций ограничивает Auth0.
- Персональные данные: email, IP, User-Agent; события живут 365 дней.

## Cross-capability interactions

### Вход в `cpfe` (ADR-031 п. 25-30)

`cpfe` запрашивает access token с audience `https://cp.malinina.ca/api`, чтобы получить claim email.

### Модули `cpbe` с tRPC

Контекст tRPC (`apps/cpbe/src/customer/actor.context.ts`) даёт каждой процедуре `actorId` - id `active` клиента или `null` для гостя; shell записывает его в контекст запроса (`packages/nest-bootstrap/src/actor-bound.context.ts`), так что логи и метаданные команд несут его. Процедура, которой нужен вход, отказывает гостю `UNAUTHORIZED` сама (`spot-lifecycle`).

## Acceptance criteria

- **Регистрация по паролю.** GIVEN email `a@x.io` нигде нет WHEN Auth0 вызывает `pre-registration` THEN 204 и `customer` `pending` с `a@x.io`; WHEN затем `registration` с `sub` `auth0|1` THEN 204, клиент `active` с `auth0|1`, одно событие `registration`.
- **Sign up даёт две строки.** GIVEN новая регистрация по паролю WHEN проходят `pre-registration`, `registration`, `login` THEN у клиента события `registration` и `login`, по одному.
- **Неверный формат.** GIVEN email `a@`, `@b.c` или `a@b` WHEN `pre-registration` THEN 422 `CUSTOMER.EMAIL_INVALID` «Некорректный email.», строк нет; `a b@c.d` THEN 400 `VALIDATION`.
- **Кириллица и punycode.** GIVEN email `иван@mail.ru`, `user@пример.рф` или `a@xn--e1afmkfd.xn--p1ai` WHEN `pre-registration` THEN 204, `customer` `pending`.
- **Email занят.** GIVEN `active` клиент с `a@x.io` WHEN `pre-registration` с `A@X.io ` THEN 422 `CUSTOMER.EMAIL_TAKEN`, строк не добавлено.
- **Стоп-список, домен.** GIVEN `('domain','spam.io')` WHEN `pre-registration` с `b@spam.io` THEN 422 `CUSTOMER.EMAIL_BLOCKED`; с `b@sub.spam.io` THEN 204.
- **Стоп-список, адрес.** GIVEN `('address','c@x.io')` WHEN `pre-registration` с `c@x.io` THEN 422 `CUSTOMER.EMAIL_BLOCKED`.
- **Повтор `pre-registration`.** GIVEN `pending` с `a@x.io` WHEN второй `pre-registration` с `a@x.io` THEN 204, одна строка, `created_at` новее.
- **`post-user-registration` не дошёл.** GIVEN `pending` с `a@x.io`, `registration` не приходил WHEN `login` с `auth0|1` THEN 204, клиент `active`, события `registration` и `login`.
- **Соцвход, новый.** GIVEN клиента с `g@x.io` нет WHEN `login` с `google-oauth2|7`, `g@x.io` THEN 204, клиент сразу `active`, события `registration` и `login`.
- **Соцвход, стоп-список.** GIVEN `('domain','x.io')` и клиента нет WHEN `login` с `google-oauth2|7`, `g@x.io` THEN 422 `CUSTOMER.EMAIL_BLOCKED`, строк нет.
- **Два аккаунта, один email.** GIVEN `active` с `a@x.io`, `auth0|1`, `email_verified = true` WHEN `login` с `google-oauth2|7`, `a@x.io` THEN 422 `CUSTOMER.EMAIL_TAKEN`.
- **Вытеснение.** GIVEN `active` с `a@x.io`, `auth0|1`, `email_verified = false` и его события WHEN `login` с `google-oauth2|7`, `a@x.io`, `emailVerified = true` THEN 204, клиент `a@x.io` - с `google-oauth2|7`, прежний удалён вместе с событиями, в outbox `CUSTOMER.DELETED.STATE` и `CUSTOMER.DELETED.DISPLACED`.
- **Вход без подтверждения не вытесняет.** GIVEN `active` с `a@x.io`, `auth0|1`, `email_verified = false` WHEN `login` с `google-oauth2|7`, `a@x.io`, `emailVerified = false` THEN 422 `CUSTOMER.EMAIL_TAKEN`, ничего не изменено.
- **Вытесненный входит снова.** GIVEN `auth0|1` вытеснен WHEN `login` с `auth0|1`, `a@x.io` THEN 422 `CUSTOMER.EMAIL_TAKEN`.
- **Повторный вход.** GIVEN `active` с `auth0|1` WHEN `login` THEN 204, одно новое событие `login`, `email_verified` из запроса.
- **Смена email.** GIVEN `active` с `a@x.io`, `auth0|1` WHEN `login` с `auth0|1`, `n@x.io` THEN 204, `customer.email` = `n@x.io`.
- **Идемпотентность.** GIVEN событие с `eventId` E принято WHEN тот же вызов с E ещё раз THEN 204, строк не добавлено, ничего не изменено.
- **Одновременный повтор.** GIVEN `pending` с `a@x.io` WHEN два одинаковых вызова `registration` (или `login`) с `eventId` E одновременно THEN оба 204, одно событие с E.
- **Обмен email.** GIVEN `active` `a@x.io` с `auth0|1` и `b@x.io` с `auth0|2`, оба с `email_verified = true` WHEN одновременно `login` `auth0|1` с `b@x.io` и `auth0|2` с `a@x.io` THEN оба 422 `CUSTOMER.EMAIL_TAKEN`, ничего не изменено, 500 нет.
- **Обновление токена.** GIVEN `event.transaction.protocol` = `oauth2-refresh-token` WHEN срабатывает `post-login` THEN `cpbe` не вызван, в access token есть claim email.
- **Без секрета.** GIVEN любой вебхук WHEN нет `Authorization` или секрет неверный THEN 401 `UNAUTHORIZED`, тело не разбирается, строк нет.
- **Кривое тело.** GIVEN верный секрет WHEN тело без `eventId` и с лишним ключом THEN 400 `VALIDATION` с обеими ошибками, строк нет.
- **`cpbe` недоступен при регистрации.** GIVEN `cpbe` не отвечает 2 с WHEN пользователь отправляет форму Sign up THEN Auth0 показывает «Регистрация сейчас недоступна, попробуйте позже.», аккаунт не создан.
- **`cpbe` недоступен при входе.** GIVEN `cpbe` не отвечает 2 с WHEN пользователь входит THEN вход запрещён, токена нет, строк нет.
- **Отказ на входе.** GIVEN `cpbe` отвечает 422 на `login` WHEN пользователь входит THEN вход запрещён с текстом `message`.
- **Email в токене.** GIVEN `cpfe` запрашивает audience `https://cp.malinina.ca/api` WHEN вход принят THEN в access token claim `https://cp.malinina.ca/email` равен email.
- **Хранение 365 дней.** GIVEN события с `occurred_at` 366 и 364 дня назад WHEN принят любой `login` THEN первое удалено, второе осталось.
- **Чистка `pending`.** GIVEN `pending` с `created_at` 25 и 23 часа назад WHEN принят любой `login` THEN первый удалён, второй остался.
- **Чистка ограничена.** GIVEN 150 `pending` старше 24 часов WHEN принят `login` THEN удалены 100 самых старых, 50 остались; WHEN следующий `login` THEN удалены и они.
- **Вход через `cpfe-local`.** GIVEN `event.client.client_id` равен `CPFE_LOCAL_CLIENT_ID` WHEN пользователь регистрируется или входит THEN `cpbe` не вызван, регистрация и вход проходят, в access token есть claim email.
- **Первый вход в прод после `cpfe-local`.** GIVEN аккаунт `auth0|9`, `l@x.io` заведён через `cpfe-local`, клиента нет WHEN `login` через `cpfe-prod` THEN email проверен по п. 2, клиент `active`, события `registration` и `login`.
- **Сбой базы.** GIVEN база падает посреди `login` WHEN вызов THEN 500, ни одна строка не изменена, вход запрещён.
- **Личность по токену.** GIVEN `active` клиент с `auth0|1` WHEN процедура tRPC вызвана с действительным токеном `sub` `auth0|1` THEN `actorId` - его id; WHEN клиент `pending` или его нет THEN `actorId` `null`.
- **Чужой токен.** GIVEN токен другого издателя, другого audience, истёкший, подписанный не ключом тенанта или без `sub` WHEN вызов THEN `actorId` `null`; процедура `spot.get` отвечает `UNAUTHORIZED`.
- **Ключи недоступны.** GIVEN ключи тенанта не читаются WHEN вызов с токеном THEN исключение, не гость.

## Open questions

None known.
