# ADR-020: Транзакция команды и outbox доменных событий

| | |
| --- | --- |
| **Status** | Accepted |
| **Date** | 2026-11-19 |
| **Author** | владелец |
| **Decided by** | владелец (2026-11-09; subject и таблица outbox - 2026-11-19; своя шина, пакеты `@bf/database` и `@bf/command-bus`, формат `schema_version` - 2026-12-06; тип результата в команде - 2026-12-21) |
| **Tags** | architecture, transactions, events, outbox |

## Context
- APP-11, DOM-IE1, ENF-5: одна транзакция на flow, событие наружу - в ней же и после сохранения, контекст не в глобалах.
- Бизнес-ошибка - `Result.err`, не exception (ADR-013): откат только по exception закоммитил бы частичные изменения.
- Транспорт - outbox `app.deo` и Debezium (ADR-021). Владелец хочет подписку широкую (все обновления) и узкую (одно событие).

## Options considered
| Развилка | Выбрано | Отклонено и почему |
| --- | --- | --- |
| Кто создаёт `updated` | агрегат: `touch` | репозиторий по diff снимков: событие рождалось бы в infrastructure (DOM-EV1) |
| Что уходит в NATS | domain event, версионируемый контракт | интеграционное событие (DOM-IE1 как есть): второй набор типов (PRG-3, PRG-4) |
| Subject | иерархия `<AGGREGATE>.<LIFECYCLE>.<EVENT>` | плоский, lifecycle в заголовке: нет подписки на все обновления |

## Decision
### Порты и транзакция
1. `TransactionManager` и `DomainEventRecorder` - порты application, реализации на `AsyncLocalStorage` (транзакция - Drizzle) в infrastructure (APP-12, DEP-4); в shared kernel - только контракты (ENF-4).
2. Контекст создаёт middleware шины на каждую команду; query его не получает (APP-10). Команда внутри открытой транзакции - ошибка (APP-9). Шина своя, без `@nestjs/cqrs` (владелец, 2026-12-06): `@bf/command-bus` - `CommandBus` с цепочкой middleware, `QueryBus` без неё, обработчики по декораторам, тип результата - в самой команде и запросе (`Command<T, E>`, `Query<T, E>`): шина выводит его, обработчик `CommandHandler<C>` обязан вернуть его же (владелец, 2026-12-21), токены портов (`TRANSACTION_MANAGER`, `DOMAIN_EVENT_RECORDER`, `CLOCK`, `ID_GENERATOR`) и часы и id по умолчанию; реализации транзакции и Recorder - `@bf/database`, он зависит от шины, не наоборот (ADR-008 п. 7). Репозиторий получает токен `DATABASE` - только `executor` (транзакция команды или пул для query), сам пул наружу не выходит.
3. `execute(fn)`: BEGIN; fn; in-process события (APP-13) до пустого буфера; `storeToPersistence()`; COMMIT.
4. COMMIT только на `ok`; `Result.err` и exception - ROLLBACK, буфер выбрасывается (ERR-2, ERR-3). Отказ со следом - `ok` с исходом (ADR-031).
5. Критичной команде реализация ставит `synchronous_commit = on` (ADR-018).

### События
6. Агрегат меняет поля только защищённым `change(field, value)` базового `AggregateRoot` (присвоить и `touch`); публичных сеттеров нет (DOM-E3).
7. За транзакцию на агрегат - одно сообщение состояния `created` / `updated` / `deleted`; payload: `aggregate_id`, `version`, `changed`, `state` (whitelist примитивов, ADP-4, DOM-V4); `deleted` несёт последнее состояние.
8. Бизнес-событие - `record(event)`: прошедшее время, payload по смыслу, `aggregate_id`, `version`. Репозиторий при `save` отдаёт `pullEvents()` в Recorder (DOM-EV1).

### Outbox и subject
9. Recorder пишет в `app.deo` (колонки - ADR-021) в транзакции команды; Debezium публикует в стрим продукта (`MAL`, `CP`, ADR-021) в порядке `seq`, тело - `payload`.
10. Domain event уходит в NATS напрямую, версия - `schema_version`. **Отступление от DOM-IE1**, модуль - все; причина - Options.
11. Subject `<AGGREGATE>.<LIFECYCLE>.<EVENT>`, верхний регистр: агрегат в единственном числе (`ORDER_ITEM`); `CREATED`, `UPDATED`, `DELETED`; `STATE` (сообщение состояния) или имя бизнес-события (`PLACED`).
12. Токены без `.`, пробелов, `*`, `>`, составные через `_`. Бизнес-событие нового агрегата - `CREATED.<EVENT>`, удалённого - `DELETED.<EVENT>`, иначе `UPDATED`; `STATE` как бизнес-событие запрещён. Бизнес-событие поздней записи агрегата, созданного в этой же транзакции, - тоже `CREATED.<EVENT>`, как его сообщение состояния. Проверяют `record` и `CHECK` в базе.
13. Подписки: `ORDER.UPDATED.*` - все обновления; `ORDER.UPDATED.STATE` - состояние; `ORDER.*.PLACED` - одно событие при любом lifecycle.
14. At-least-once: NATS отбрасывает дубли по `Nats-Msg-Id` = `event_id`; консьюмер идемпотентен по `event_id`, устаревшее отбрасывает по `version`.
15. `schema_version` - целое число на subject, начиная с 1; растёт, только когда поле payload удалено, переименовано или сменило тип; новое поле версию не меняет (владелец, 2026-12-06). Мониторинг размера outbox - строка бэклога вместе с первой возможностью (владелец, 2026-12-06).

## Consequences
- Плюс: один механизм на любую команду; откат и для бизнес-ошибки; событие не опережает коммит.
- Минус: состояние агрегата - публичный контракт: переименование поля - новая `schema_version`.
- Минус: два сообщения на одно изменение (состояние и бизнес-событие); длинный flow держит транзакцию.

## Confirmation
- `CHECK` формата subject (`packages/migrate/migrations/0000_outbox_and_heartbeat.sql`); `pnpm cdc:test:<backend>` - строка `deo` приходит на свой subject с `Nats-Msg-Id`.
- `packages/database/src/infrastructure/drizzle-transaction-manager.e2e.test.ts` (Postgres, DDL `deo` из миграции платформы): `ok` пишет строку и outbox, `err` и exception не оставляют строк в `deo`, `change` попадает в `changed`, два сохранения - одно сообщение состояния, создание и правка - одна строка `CREATED` со всеми полями, две команды одновременно не видят друг друга, поздний continuation после COMMIT транзакции не видит, вложенная команда отклонена, `CHECK` subject; через `DatabaseModule` и `CommandBusModule`: события реакции доходят до `deo`, команда из реакции откатывает всю команду.
- `packages/kernel/src/command.test.ts`: обработчик с другим результатом или необъявленным отказом не компилируется, команда не проходит вместо запроса.
- `packages/kernel/src/aggregate-root.test.ts`: `record` отклоняет `STATE` и не-токен, версия растёт раз на сохранение; `packages/command-bus/src/command-bus.module.test.ts`: реакции in-process в той же транзакции, `err` без реакций, query вне транзакции.

## Revisit when
- Второй потребитель требует контракт, не равный форме агрегата (п. 10).
- Транзакция flow превышает допустимое время под нагрузкой.
- `AsyncLocalStorage` не переносит контекст через воркеры или шину.

## Related
- ADR-002, ADR-013, ADR-018, ADR-021, ADR-022, ADR-031.
