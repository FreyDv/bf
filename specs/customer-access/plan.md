# План: регистрация и вход клиента checkpoints (`customer`, `cpbe`)

Спека: [spec.md](spec.md) (`ready-to-develop`). Решения: ADR-031 п. 33-34, ADR-020, ADR-018, ADR-019, ADR-015, ADR-013, ADR-009.
Шина команд - своя, маленькая (владелец, 2026-12-06).

## Порядок PR

1. **Фундамент backend** - сделан (#158): `@bf/kernel` (`AggregateRoot` с `change`, `record`, `markDeleted`, `pullEvents`, `version`; `Command`, порты `TransactionManager`, `DomainEventRecorder`, `Clock`, `IdGenerator`), `@bf/command-bus` (`CommandBus`, `CommandMetadataFactory`, `@CommandHandlerFor`, токены `CLOCK`, `ID_GENERATOR`, `DOMAIN_EVENT_RECORDER`), `@bf/database` (`DATABASE`, транзакция на `AsyncLocalStorage`, запись в `app.deo`).
2. **Модуль `customer`** + спека + этот план (ветка `feat/customer-access`), слайс за слайсом (AIP-3); `CUSTOMER.>` в subjects стрима `CP` вместо заглушки (ADR-021 п. 16); миграции перед e2e (ADR-015 п. 19, SCHEMA-2 закрыта); код Actions с тестами; строки бэклога OUTBOX-1 (мониторинг и уборка `app.deo`) и BOUNDARY-1.
3. **Auth0**: API `https://cp.malinina.ca/api`, три Actions из `deploy/auth0/actions/` в тенант через Auth0 MCP, секреты Actions (`CPBE_URL`, `CPBE_AUTH0_HOOK_SECRET`, `CPFE_LOCAL_CLIENT_ID`), audience в `cpfe`; `CPBE_AUTH0_HOOK_SECRET` в sealed secret `cpbe-secrets` (владелец, ADR-028).

## Architecture conformance

- **Module:** `customer` (клиент checkpoints) - classification: `domain-rich` (PRG-1) - состояния `pending`/`active` с переходами, уникальность email, правило стоп-списка, правило завершения при входе.
- **Slices (STR-2):**
  - `commands/start-registration/` - `POST /api/auth0/pre-registration`;
  - `commands/complete-registration/` - `POST /api/auth0/registration`;
  - `commands/record-login/` - `POST /api/auth0/login`.
  - Queries нет (просмотр учёта вне спеки).
- **Files by layer (STR-6, STR-7)**, корень `apps/cpbe/src/customer/`:
  - domain: `domain/customer.aggregate.ts`; `domain/value-objects/email.value-object.ts`; `domain/customer.types.ts` (`CustomerStatus`, `AccessFacts`, `BlocklistEntry`); `domain/customer.errors.ts`; `domain/customer-access.domain-service.ts` (`checkEmailEligibility`, `resolveActivation`, `takeOverEmail`, `displaceUnverifiedHolder`, сроки `accessEventCutoff` - 365 дней, `abandonedRegistrationCutoff` - 24 часа). Отдельных классов событий нет: бизнес-события агрегат пишет `record()` базового `AggregateRoot` (ADR-020 п. 8).
  - application: `application/ports/customer.repository.port.ts`, `application/ports/email-blocklist.port.ts`, `application/ports/access-log.port.ts`; двойники `application/ports/*.in-memory.ts` и общий контекст тестов `application/customer-ports.in-memory.ts` (TST-4, TST-5).
  - commands: `<slice>/<slice>.command.ts`, `<slice>/<slice>.service.ts` (обработчик, `@CommandHandlerFor`), `<slice>/<slice>.controller.ts`, `<slice>/<slice>.request.dto.ts`.
  - infrastructure: `infrastructure/customer.persistence-model.ts` (`customer`, `customer_access_event`, `email_blocklist`), `infrastructure/customer.mapper.ts`, `infrastructure/customer.repository.ts` (`lockAccount`, `lockEmails` - advisory-блокировки в порядке п. 9 спеки; строки `FOR UPDATE`; чистка - `LIMIT 100` и `SKIP LOCKED`; проверка `version` при записи), `infrastructure/access-log.adapter.ts` (`has` сначала блокирует `event_id`), `infrastructure/email-blocklist.adapter.ts`.
  - interface adapters: `auth0-hook.guard.ts` (секрет `Bearer`, сравнение sha256-дайджестов за постоянное время), `auth0-hook.filter.ts` (401/400/422 как построены, остальное - 500 `INTERNAL`), `dtos/auth0-hook-error.response.dto.ts`. Guard и filter общие для трёх слайсов, поэтому в корне модуля; правило `MODULE_ADAPTER` в `.dependency-cruiser.mjs` ставит их под правила адаптеров (фикстуры в `scripts/boundaries.test.ts`).
  - wiring: `customer.module.ts` (адаптеры к портам, `auth0HookSecret` - пустой секрет останавливает старт), `customer.tokens.ts`.
- **Aggregates, VOs, invariants (DOM-E3, DOM-V2):**
  - `Customer` (root): `active` <=> есть `auth0UserId` и `activatedAt` (проверка в `restore`); переходы `startRegistration`, `restartRegistration` (только `pending`), `activate` (только `pending`), `createActive`, `recordLogin` (только `active`, берёт email и `email_verified`), `discard` (только `pending`), `displace` (только `active` с `email_verified = false` и только чужим аккаунтом; `DISPLACED`).
  - `Email`: нормализация `trim().toLowerCase()`, простое правило (VAL-3, владелец 2026-12-07): без пробельных символов, ровно один `@`, непустая локальная часть, в домене `.` и нет пустых меток, длина <= 254; полный формат - Auth0, DTO его не проверяет; `domain`.
  - Доменный сервис (DOM-S1): `checkEmailEligibility` - стоп-список по адресу и домену целиком, затем занятость другим `active` -> `Result<void, EmailBlocked | EmailTaken>`; `resolveActivation` - правило п. 4 спеки; `takeOverEmail` - п. 5 (`pending` с новым email отдаётся на удаление); `displaceUnverifiedHolder` - п. 10 (подтверждённый email вытесняет неподтверждённого держателя; его учёт удаляет `AccessLog.removeOf`, без `ON DELETE CASCADE`).
- **Domain events, transaction (DOM-EV1, APP-11):**
  - состояние `CUSTOMER.CREATED|UPDATED|DELETED.STATE` - базовый `AggregateRoot` (ADR-020 п. 7);
  - `ACTIVATED` (`CUSTOMER.UPDATED.ACTIVATED` / `CUSTOMER.CREATED.ACTIVATED`) и `LOGGED_IN` (`CUSTOMER.UPDATED.LOGGED_IN` / `CUSTOMER.CREATED.LOGGED_IN`); `DISPLACED` (`CUSTOMER.DELETED.DISPLACED`, `byAuth0UserId`);
  - строки `customer_access_event` пишут сами сервисы через порт `AccessLog`, а не обработчик события: обработчик получает `DomainEvent`, чей payload уходит в outbox и NATS, а IP и User-Agent в события не попадают (спека). Реакции in-process нет;
  - одна транзакция на команду (middleware шины): агрегат, строки учёта, outbox; чистка устаревшего (п. 6 спеки) - в транзакции `record-login`.
- **Ports (PRG-3):** `CustomerRepository` (агрегат, INF-4) - Drizzle; `EmailBlocklist` (I/O) - Drizzle; `AccessLog` (I/O: `has`, `append`, `removeOf`, `removeOccurredBefore`) - Drizzle; `Clock`, `IdGenerator` (DEP-6, детерминированные тесты); `TransactionManager`, `DomainEventRecorder` - фундамент.
- **Errors (ERR-1..4):**
  - все три слайса: `Result<void, EmailRefusal>`, `EmailRefusal = EmailInvalid | EmailTaken | EmailBlocked`;
  - коды `CUSTOMER.EMAIL_INVALID` (из `Email`; DTO уже отфильтровал формат), `CUSTOMER.EMAIL_TAKEN`, `CUSTOMER.EMAIL_BLOCKED`; контроллер: 422 по коду, 400 `VALIDATION` (Zod, все ошибки), 401 guard, остальное 500 через filter.
  - Лог 500 - `Logger` Nest на краю модуля (идёт в pino оболочки): бизнес-модуль не берёт токен `LOGGER` (ADR-016 п. 20, владелец 2026-12-07); пишутся вид ошибки и SQLSTATE (у `DrizzleQueryError` - из `cause`), без текста.
- **DTOs (ADP-3, ADP-4):** три request DTO (Zod, `.strict()`, ADR-009 п. 4) - тела из спеки; email обрезается, 1..254 без пробельных символов (формат - в `Email`, 422), `ip` - IPv4/IPv6/`null`, `userAgent` режется до 512 в DTO `login`; ответ 204 без тела; ошибки - построители в `dtos/auth0-hook-error.response.dto.ts` (whitelist). tRPC не затронут.
- **List queries with a filter:** нет.
- **Tests (TST-1..5):**
  - domain unit: `customer.aggregate.test.ts`, `email.value-object.test.ts`, `customer-access.domain-service.test.ts`;
  - use case: `<slice>.service.test.ts` с in-memory двойниками портов;
  - behavioural: `customer-access.e2e.test.ts` - контроллеры через `AppModule` против `cp_test` (`openSharedTestDatabase`, TST-3), миграции перед прогоном (`pnpm db:migrate:test`, шаг CI `Migrations on the test databases`);
  - Actions: `deploy/auth0/actions/actions.test.ts` (`pnpm auth0:actions:test`, шаг CI `Auth0 Actions`) - недоступность, текст отказа, claim email, `cpfe-local`, обновление токена без вызова `cpbe`, предел 2 с у всех трёх.
- **Boundary check:** dependency-cruiser, `.dependency-cruiser.mjs`, CI `Architecture boundaries` - проходит; добавлено ужесточение `MODULE_ADAPTER` (ADR-013 п. 4).
- **Rule IDs deliberately not applied:** none.
