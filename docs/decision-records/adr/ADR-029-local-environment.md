# ADR-029: Локальная среда: docker compose

| | |
| --- | --- |
| **Status** | Accepted |
| **Date** | 2026-12-03 |
| **Author** | владелец |
| **Decided by** | владелец (docker compose и паритет с DO, 2026-11-11; один логин для всего, 2026-12-03) |
| **Tags** | stack, local, infra |

## Context
- В кластере работают Postgres 18, NATS JetStream и Debezium (ADR-018, ADR-021, ADR-022); тестам нужны те же сервисы (TST-2, TST-3).
- Владелец хочет локально docker compose, а Postgres - таким же, как на DO.
- На `bfdb` PostgreSQL 18.6, `wal_level=logical`, `max_replication_slots=20`, один логин `doadmin` с REPLICATION и без суперпользователя (ADR-018).
- Образы закрепляются точно и проходят кулдаун 7 дней (ADR-006).

## Options considered
| Развилка | Выбрано | Отклонено и почему |
| --- | --- | --- |
| Способ | docker compose (выбор владельца) | другие не сравнивались |
| Версия Postgres | 18.6, как на `bfdb`, раньше кулдауна | версия после кулдауна: расходится с DO (исключение - ADR-006) |

## Decision
1. Локальные сервисы описывает `compose.yaml` в корне (`name: bf`); файлы сервисов - в `deploy/local/`.
2. Сервисы: Postgres (`wal_level=logical`, `max_replication_slots=20`, базы `mal_dev`, `mal_test`, `cp_dev`, `cp_test`; имя помечает тестовую, TST-3), NATS с JetStream на томе, `nats-streams` (профиль `streams`), Debezium Server (профиль `cdc`).
3. Один логин `doadmin`, как на `bfdb` (ADR-018): не суперпользователь, LOGIN, CREATEROLE, CREATEDB, REPLICATION, BYPASSRLS, то же членство в группах; пароль `bf_local_only` - не секрет.
4. `doadmin` владеет всеми четырьмя базами и схемой `app` в каждой; `app` создаёт init, хотя на `bfdb` её создаёт раннер (ADR-019 п. 4): общая схема `@bf/test-db` ждёт её до миграций (ADR-015 п. 18; миграции перед e2e - SCHEMA-2); суперпользователь `postgres` только выполняет `deploy/local/postgres/init/` на пустом томе, после правки init - `pnpm local:reset`.
5. Под `doadmin` работают приложение, Debezium, `pnpm test:e2e` и `pnpm migrations:check`.
6. Параметры сервера (WAL, память, `synchronous_commit=off`, таймауты) - флаги `compose.yaml` по снимку `docs/runbooks/bfdb-postgres.md`.
7. Порты Postgres и NATS привязаны к `127.0.0.1` и переопределяются через `.env`; имена баз и пароль `doadmin` фиксированы.
8. `nats-streams` применяет те же файлы стримов, что Job кластера (`deploy/nats-streams/streams/`); Debezium читает тот же файл настроек (`deploy/debezium/application.properties`); слот и публикацию создают миграции (ADR-021).
9. Команды: `pnpm local:up` (`docker compose up -d --wait`, затем `nats-streams`), `local:cdc`, `local:down`, `local:reset` (с томами).
10. Образы с точной версией: `postgres:18.6`, `nats:2.15.2-alpine`, `natsio/nats-box:0.20.0@sha256:...`, `quay.io/debezium/server:3.7.0.Final@sha256:...`.
11. Версии равны кластеру: Postgres - `bfdb`, NATS - чарту (ADR-022), Debezium - `deploy/debezium`; поднимаются вместе с кластером.

## Consequences
- Плюс: сервисы, события и очередь локально и в CI (ADR-024) те же по типу и версии, что в кластере.
- Минус: паритет с DO неполный: нет `aiven_extras`, служебных ролей DO, `pghoard` и лимитов тарифа; параметры скопированы по снимку и разойдутся, если DO их изменит.
- Минус: `synchronous_commit=off`, как на DO: локально тоже возможна потеря последних транзакций при сбое.
- Минус: init выполняется только на пустом томе; правка требует `local:reset` и теряет данные.

## Confirmation
- CI: `pnpm test:e2e`, `pnpm cdc:test:<backend>` и `pnpm migrations:check` под `doadmin` на этом `compose.yaml` (ADR-024); `scripts/check-migrations.ts` берёт образ Postgres из `compose.yaml`.
- Параметры и роль сверены с `bfdb` запросами к `pg_settings` и `pg_roles` (`docs/runbooks/bfdb-postgres.md`); повторная сверка - вручную.

## Revisit when
- DO обновил версию Postgres или параметры `bfdb`.
- Образы в кластере и локально расходятся на мажорную версию.
- Локальный запуск тяжелее разработки (память, время старта).

## Related
- ADR-006, ADR-015, ADR-018, ADR-019, ADR-021, ADR-022, ADR-024; TST-2, TST-3.
- Runbook `docs/runbooks/bfdb-postgres.md`.
