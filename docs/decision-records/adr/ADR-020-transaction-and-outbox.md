# ADR-020: Транзакция команды и outbox доменных событий

| | |
| --- | --- |
| **Status** | Accepted |
| **Date** | 2026-11-19 |
| **Author** | владелец |
| **Decided by** | владелец (2026-11-09; subject и таблица outbox - 2026-11-19) |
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
2. Контекст создаёт middleware шины на каждую команду; query его не получает (APP-10). Команда внутри открытой транзакции - ошибка (APP-9).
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
12. Токены без `.`, пробелов, `*`, `>`, составные через `_`. Бизнес-событие нового агрегата - `CREATED.<EVENT>`, удалённого - `DELETED.<EVENT>`, иначе `UPDATED`; `STATE` как бизнес-событие запрещён. Проверяют `record` и `CHECK` в базе.
13. Подписки: `ORDER.UPDATED.*` - все обновления; `ORDER.UPDATED.STATE` - состояние; `ORDER.*.PLACED` - одно событие при любом lifecycle.
14. At-least-once: NATS отбрасывает дубли по `Nats-Msg-Id` = `event_id`; консьюмер идемпотентен по `event_id`, устаревшее отбрасывает по `version`.
15. Формат `schema_version` и мониторинг размера outbox - спека первой возможности.

## Consequences
- Плюс: один механизм на любую команду; откат и для бизнес-ошибки; событие не опережает коммит.
- Минус: состояние агрегата - публичный контракт: переименование поля - новая `schema_version`.
- Минус: два сообщения на одно изменение (состояние и бизнес-событие); длинный flow держит транзакцию.

## Confirmation
- `CHECK` формата subject (`packages/migrate/migrations/0000_outbox_and_heartbeat.sql`); `pnpm cdc:test:<backend>` - строка `deo` приходит на свой subject с `Nats-Msg-Id`.
- Кода портов нет - ревью `ddd-review`. С кодом: откат не оставляет строк в `deo`, `change` попадает в `changed`, `record` отклоняет `STATE`.

## Revisit when
- Второй потребитель требует контракт, не равный форме агрегата (п. 10).
- Транзакция flow превышает допустимое время под нагрузкой.
- `AsyncLocalStorage` не переносит контекст через воркеры или шину.

## Related
- ADR-002, ADR-013, ADR-018, ADR-021, ADR-022, ADR-031.
