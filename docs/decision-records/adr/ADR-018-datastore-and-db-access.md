# ADR-018: Хранилище: PostgreSQL, Drizzle, подключение, надёжность записи

| | |
| --- | --- |
| **Status** | Accepted |
| **Date** | 2026-12-03 |
| **Author** | владелец, агент |
| **Decided by** | владелец (Postgres, Drizzle, запрет `DATABASE_URL`, один логин 2026-12-03: «один кред для доступа к базе им будут пользоваться все»; базы `mal` и `cp` вместо `bf` 2026-12-04; п. 7 - 2026-12-09); агент по поручению владельца (SSL, надёжность записи) |
| **Tags** | datastore, security, ssl, transactions |

## Context
- Заказы, платежи и аналитика реляционные; нужны транзакции между агрегатами (APP-11).
- `bfdb` - управляемый Postgres 18 DO (ADR-023); `doadmin` - LOGIN, CREATEROLE, CREATEDB, REPLICATION, BYPASSRLS, не суперпользователь (`docs/runbooks/bfdb-postgres.md`).
- REPLICATION есть только у `doadmin`: она нужна Debezium и миграции слота (ADR-021, ADR-019).
- DO держит `synchronous_commit=off` на кластере; окно потери - до 3 x `wal_writer_delay` (200 мс на `bfdb`), около 600 мс; режим меняется на уровне транзакции.
- Два продукта (ADR-008): backend `malbe` (пирожные) и `cpbe` (checkpoints); владелец, 2026-12-04: «две отдельные DB вместо схем, bf больше не будет».
- Пароль внутри одного URL надо кодировать, CA в URL не передать, запечатанное целое значение не показывает, чего не хватает.

## Options considered
| Развилка | Выбрано | Отклонено и почему |
| --- | --- | --- |
| Хранилище и слой | PostgreSQL + Drizzle | Kysely, Prisma - выбор владельца; DynamoDB, SQLite - нет транзакций между агрегатами |
| Логин | `doadmin` для всего | роли по назначению: bootstrap, SCRAM, `SET ROLE`, второй секрет без единой фичи |
| База | по одной на продукт: `mal`, `cp` | одна `bf` со схемой на продукт: изоляция только на дисциплине, общий слот и общий CDC-поток; `defaultdb`: служебная база DO, имя расходится с локальной |
| SSL | `verify-full` по CA DO | `require`: шифрует, сервер не проверяет |
| Поля подключения | семь `DB_*` в секрете | `DATABASE_URL`: запрещён владельцем; часть полей в `env`: чарт не проверит полноту |
| Сборка URL | пакет `@bf/db-utils` | код в каждом приложении; shared kernel (ENF-4) |
| Надёжность записи | кластер `off`, критичные команды `on` | `on` для всех: fsync каждой команде без замеров; `wal_writer_delay` ниже: окно ненулевое |
| Что критично | критерий-класс плюс список | только список: деньги и заказы забудутся |

## Decision
### Хранилище
1. Основное хранилище - PostgreSQL 18 (`bfdb`, ADR-023); миграции - ADR-019.
2. Слой запросов - Drizzle; persistence-модель отдельно от domain (INF-5); строки валидируются при чтении (VAL-4, INF-7).

### Логин и база
3. Все клиенты `bfdb` входят под `doadmin`: Job миграций, `malbe`, `cpbe`, кроны, консюмеры NATS, Debezium, `postgres_exporter`. Других ролей нет.
4. Базы `mal` (`malbe`) и `cp` (`cpbe`), в каждой схема `app` - владелец `doadmin`; backend ходит только в свою базу; `defaultdb` - только база подключения `postgres_exporter` (ADR-017 п. 14), данных в ней нет. Локально `mal_dev`, `mal_test`, `cp_dev`, `cp_test` (ADR-029): разница только в `DB_NAME`. Базы создаёт владелец (red flag 1; `doctl databases db create`), схему `app` - раннер миграций (ADR-019 п. 4).
5. Ни `GRANT`, ни `SET ROLE`, ни прав по умолчанию.
6. Пароль выдаёт DO; он запечатан в `malbe-secrets`, `cpbe-secrets`, `debezium-mal`, `debezium-cp` и `bfdb-monitoring` (ADR-028). Ротация - сброс в DO, перезапечатать все пять, выкатить (runbook).
7. Пулов DO нет, `max_connections=100`; `CONNECTION LIMIT` не задаётся. Пул backend (`@bf/database`): `max` 5 на под, `idleTimeoutMillis` 30 000 - сотню делят оба backend с репликами, Job миграций, Debezium и экспортер; ошибка простаивающего клиента пишется в лог (ADR-016), процесс живёт (агент, 2026-12-07; владелец подтвердил 2026-12-09: пул PgBouncer в DO не создаём - режим Transaction ломает сессионный `pg_advisory_lock` раннера миграций, Debezium читает репликацию только прямым подключением, а занято около 15 соединений из 97).

### SSL
8. Production: `verify-full` по CA DO, приватный хост `private-bfdb-...` в VPC (сертификат его покрывает). Режим ниже - запуск запрещён; страж при старте - DBSEC-8. Локально и в CI SSL нет.
9. `ssl_min_protocol_version` DO не показывает и менять не даёт - принятый риск: клиент требует TLSv1.2, доступ только с доверенных источников (ADR-030).

### Подключение
10. `DATABASE_URL` запрещён везде (вендорный хук и `docs/standards/**` слово сохраняют). Секрет БД несёт все семь: `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_SCHEMA`, `DB_SSL_MODE`, `DB_USER`, `DB_PASSWORD`; `DB_SSL_CA_FILE` ставит чарт.
11. Локально и в CI: `127.0.0.1`, `5432`, `mal_test` (у `cpbe` - `cp_test`), `app`, `disable`, `doadmin`, `bf_local_only`.
12. `@bf/db-utils` (`packages/db-utils`), без runtime-зависимостей: `readDbConfig(env)` проверяет порт 1-65535, режим libpq, `DB_SCHEMA` `^[A-Za-z_][A-Za-z0-9_]*$` и называет все ошибки одной, без значений.
13. `buildConnectionUrl(config)`: `postgres://`, логин и пароль в percent-encoding, `sslmode`, `sslrootcert` при CA, `options=-c search_path=<схема>`.
14. Domain и application `@bf/db-utils` не импортируют.

### Секрет и CA в чарте `app`
15. Deployment, CronJob и Job миграций читают один главный секрет `<fullname>-secrets` (`apps/<app>/.env.production`) и `env`; своего секрета у Job нет.
16. `extraSecrets.<name>.encryptedData` - SealedSecret `<fullname>-<name>-secrets`, волна `-1`, строгая область; в под - только по имени в `envFromSecrets`.
17. CA: PEM в `dbCa.pem` -> ConfigMap `<fullname>-db-ca` (волна `-1`), файл `/etc/bf/db-ca/ca.crt` только для чтения в трёх workload, `DB_SSL_CA_FILE` в них же.
18. Чарт не рисуется (сообщение - только имена ключей): `migration.enabled` без главного секрета или без `dbCa.pem`; секрет с частью `DB_*`; секрет БД без `dbCa.pem`.
19. Под Deployment перезапускают `checksum/secret` и `checksum/db-ca`; у CronJob и Job контрольных сумм нет.

### Надёжность записи
20. Кластер остаётся `synchronous_commit=off`; compose его повторяет (ADR-029).
21. Критичная команда ставит `SET LOCAL synchronous_commit = on` первым оператором своей транзакции - только в реализации `TransactionManager` (ADR-020); domain и handler о нём не знают (DEP-3, APP-1); queries режим не меняют.
22. Критерий: потеря подтверждённого результата возвращает отозванный доступ или необратима для внешнего мира. Деньги и заказы подпадают, когда появятся.
23. Список (ADR-031): отзыв сессии и «выйти везде», сброс пароля оператором, выдача и отзыв разрешений, команда входа целиком (запись счётчика неудач коммитится с ней). Создание аккаунта - не критично.
24. Не гарантируется: на одном узле `on` - только локальный fsync, не защита от потери диска (от неё - бэкапы DO и PITR, ADR-030 п. 13).

## Consequences
- Плюс: один логин, никаких грантов и bootstrap; Debezium и слот работают без выдачи REPLICATION.
- Плюс: нехватка поля или CA видна при `helm template`; пароль с любым символом не ломает URL.
- Плюс: fsync платят только критичные команды.
- Минус: утечка любого секрета БД даёт DDL, создание ролей, чтение WAL и обход RLS.
- Минус: пароль в пяти SealedSecret - ротация трогает пять файлов; смена пароля перезапускает Deployment.
- Минус: команда вне списка может ответить «успех» и потерять строку outbox при сбое узла (окно ~600 мс).
- Минус: смену CA DO правят руками в `dbCa.pem` (`deploy/apps/malbe/values.yaml`, `deploy/apps/cpbe/values.yaml`, `deploy/debezium/values.yaml`).
- Минус: две базы - два слота, два Debezium, две истории миграций; таблицы одного продукта из другого не видны (это и цель).

## Confirmation
- `pnpm charts:test` (`scripts/charts.test.ts`): один секрет у Deployment и Job, CA в трёх workload, отказы, контрольные суммы, нет `DATABASE_URL`.
- `pnpm test` - юнит-тесты `packages/db-utils/src/db-utils.test.ts`; `pnpm deps` и `pnpm deps:test` - правило `db-utils-not-in-domain-or-application` в `.dependency-cruiser.mjs`.
- `pnpm test:e2e`, `pnpm migrations:check`, `pnpm cdc:test:<backend>` под `doadmin` (`.github/workflows/ci.yml`).
- `SET LOCAL` под `doadmin` на `bfdb` проверен владельцем 2026-11-17 (runbook). Механизм и тест `SHOW synchronous_commit` - DBSEC-4, страж SSL - DBSEC-8: не построены.

## Revisit when
- Появился потребитель с другим уровнем доверия (MCP, отчёты, внешний доступ), аудит или требование разделить права.
- DO отобрал у `doadmin` REPLICATION или CREATEDB; сертификат перестал покрывать приватный хост.
- Драйвер не читает `sslrootcert` из URL или иначе трактует `verify-full`.
- Замер fsync на критичном коммите слишком дорог, или `on` для всех дёшев.
- Появилась реплика или DO стал менять параметр кластера; потеряна подтверждённая транзакция вне списка.
- Объём требует второго хранилища, или Drizzle перестал поддерживаться.

## Related
- ADR-019, ADR-020, ADR-021, ADR-023, ADR-028, ADR-029, ADR-030, ADR-031; `docs/runbooks/bfdb-postgres.md`; backlog DBSEC-4, DBSEC-8, BACKUP-1.
