# ADR-093: Объекты CDC в базе: имя слота, колонки `deo`, heartbeat, порядок выката, алерт WAL

| | |
| --- | --- |
| **Status** | Accepted |
| **Date** | 2026-11-23 |
| **Author** | владелец |
| **Decided by** | владелец, в чате 2026-11-21..23: «А, два PR»; имя слота `<база>_slot` («A»); колонки `deo` с `CHECK` («А»); DEPLOY-2 сразу после PR2 («Б»); алерт WAL в PR2 («А»); владелец 2026-12-03: один кред для всех, без ролей |
| **Tags** | database, cdc, monitoring |

## Context

- ADR-089: слот и публикация `bf_slot`, outbox `app.deo` с колонками ADR-025 п. 8, `public.cdc_heartbeat`, алерт WAL 5/15 ГБ - в CDC-3.
- Имя слота уникально на весь сервер; локально `bf_dev` и `bf_test` в одном Postgres (ADR-033).
- `correlationId` в `RequestContext` - UUID или `null` вне запроса (`packages/kernel/src/request-context.port.ts`).
- Метрика `pg_replication_slots_pg_wal_lsn_diff` уже собирается (`deploy/argocd/postgres-exporter.yaml`), правила алерта нет.

## Options considered

| Развилка | Выбрано | Отклонено |
|---|---|---|
| Имя слота | `<база>_slot` | `bf_slot` везде: второй Postgres локально или без CDC на `bf_dev` |
| `subject` | `CHECK` формата | только проверка в `record` |
| Когда слот на `bfdb` | DEPLOY-2 сразу после PR2 | ждать Debezium (CDC-3); слот под флагом |
| Алерт WAL | в PR2 | в CDC-3 |

## Decision

1. **Слот и публикация** - `current_database() || '_slot'`: `bf_slot` на кластере, `bf_dev_slot` и `bf_test_slot` локально и в CI. Debezium берёт `slot.name` из `DB_NAME`. **Уточняет** ADR-089 п. 1.
2. **`app.deo`:** `seq bigserial` PK; `event_id uuid NOT NULL UNIQUE`; `aggregate_type text NOT NULL`; `aggregate_id uuid NOT NULL`; `subject text NOT NULL CHECK (subject ~ '^[A-Z][A-Z0-9_]*\.(CREATED|UPDATED|DELETED)\.[A-Z][A-Z0-9_]*$')`; `version bigint NOT NULL`; `schema_version integer NOT NULL`; `payload jsonb NOT NULL`; `occurred_at timestamptz NOT NULL` (задаёт код); `correlation_id uuid NOT NULL` (вне запроса `record` создаёт новый); `causation_id uuid NULL`; `user_id uuid NULL`. Других индексов нет.
3. **`public.cdc_heartbeat`:** `id smallint PRIMARY KEY CHECK (id = 1)`, `ts timestamptz NOT NULL`; миграция вставляет строку `id = 1`.
4. **`debezium.debezium_offsets`** - по DDL Debezium (ADR-089 п. 10), схема `debezium` - обычной миграцией.
5. **Два PR.** PR1: снятие модели ролей - один логин `doadmin` в коде, CI, локальной среде, записях и runbook (ADR-053). PR2: раннер и drizzle-kit (ADR-092), миграции `app.deo`, `public.cdc_heartbeat`, `debezium.debezium_offsets` (п. 2-4), слот, повторяемый шаг публикации, алерт WAL (п. 7).
6. **Выкат.** DEPLOY-2 включает Job сразу после PR2: слот появится на `bfdb` раньше Debezium (CDC-3).
7. **Алерт WAL** слота (ADR-089 п. 11: предупреждение 5 ГБ, критичный 15 ГБ) - правило Grafana в PR2 на существующую метрику. Из CDC-3 эта часть уходит.

## Consequences

- Positive: один файл миграции работает во всех средах; неверный subject не доходит до NATS.
- Positive: миграции на `bfdb` не ждут Debezium; рост WAL виден с 5 ГБ.
- Negative: до CDC-3 слот без читателя копит WAL; при алерте - поднять Debezium или удалить слот руками (runbook).
- Negative: тип `user_id` (uuid) - до решения AUTH-3; иначе - новая миграция.

## Confirmation

- `pnpm migrations:check`: слот `<база>_slot` создан, повтор ничего не меняет; вставка `deo` с неверным subject отклонена.
- Правило алерта в `pnpm charts`; на кластере - видно в Grafana после выката.

## Revisit when

- WAL слота дошёл до 5 ГБ до CDC-3.
- AUTH-3 выбрал для аккаунта не UUID.

## Related

ADR-025 (п. 8), ADR-033, ADR-053, ADR-086, ADR-088, ADR-089 (п. 1 уточнён, п. 11 частью перенесён), ADR-092.
