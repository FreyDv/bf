# ADR-094: Bootstrap и модель bfdb: реализация (PR1 строки CDC-1)

| | |
| --- | --- |
| **Status** | Accepted |
| **Date** | 2026-11-29 |
| **Author** | владелец |
| **Decided by** | владелец, 2026-11-29, развилки PR1 строки CDC-1: упаковка кода, `pg` и `@types/pg`, секреты Job, пароль без значения, повтор без изменений, передача хеша, имена переменных, состояние живой `bfdb`, права `doadmin` на `bf`, объём bootstrap, локальная среда и CI, e2e, старые файлы |
| **Tags** | database, security, migrations, ci, local |

## Context

- ADR-091 п. 3-5 описывает bootstrap и модель `bfdb` в общих чертах; ADR-093 п. 5 отдаёт его PR1 строки CDC-1, раннер миграций и объекты CDC - PR2.
- Живая `bfdb` не чистая: на ней применены `database/roles/01-03` (`docs/runbooks/bfdb-postgres.md`, «Роли и база `bf`»): база и схема `app` у `migrator`, права по умолчанию `FOR ROLE migrator`, `CREATE` на базе у `migrator`, `search_path` роли.
- Runtime-образ backend содержал только `dist` и prod `node_modules`, без `pnpm` и без корневой `database/`.
- `readDbConfig` читал только `DB_*` и требовал `DB_SCHEMA`; у входа `doadmin` схемы нет.
- `doadmin` не суперпользователь: `ALTER DATABASE ... OWNER` требует у него CREATEDB и SET на `bf`; `ALTER SCHEMA ... OWNER` - CREATE на базе; пароль роли без `pg_authid` не сверить.
- Образ `postgres` доверяет любому входу на `127.0.0.1` внутри контейнера: проверка входа по паролю идёт через адрес контейнера.

## Options considered

Альтернативы названы только у развилок, где они были на столе; у остальных пунктов их нет, и записи они не нужны.

| Развилка | Выбрано | Отклонено |
|---|---|---|
| «Второй прогон ничего не меняет» при случайной соли (п. 5) | сравниваются атрибуты, членства, владельцы, ACL и права по умолчанию; пароль ставится на каждом прогоне | детерминированная соль (отступает от ADR-091 п. 4); вход пробным соединением и пропуск `ALTER ROLE` (ротация перестаёт работать сама) |
| `scripts/check-migrations.ts` в PR1 (п. 13) | строит модель через bootstrap; перевод на журнал - PR2 | оставить старые файлы ролей до PR2; временная модель |

## Decision

1. **Упаковка.** Код - `apps/backend/scripts/db/bootstrap.ts` и `scram.ts`; Node 26 запускает `.ts` без сборки (только стираемый TypeScript, `import type`, `.ts` в относительных импортах). SQL - `database/bootstrap/NN-*.sql` в корне, как в ADR-091 п. 3. `apps/backend/Dockerfile` кладёт в runtime-образ `apps/backend/scripts` и `database/bootstrap` (юнит-тесты скриптов исключает `.dockerignore`), скрипт ищет `database/bootstrap` вверх от себя. `apps/backend/tsconfig.json` и `vitest.config.ts` включают `scripts`; `tsconfig.build.json` их не собирает. `pnpm db:bootstrap` - корневой скрипт turbo (`db:bootstrap` с `^build`, переменные в `passThroughEnv`) над `node scripts/db/bootstrap.ts`. `.dependency-cruiser.mjs` не менялся. Согласуется с ADR-092 п. 4 (`apps/backend/scripts/`).
2. **Зависимости.** `pg@8.23.1` (`dependencies`, опубликован 2026-09-30) и `@types/pg@8.23.1` (`devDependencies`, опубликован 2026-08-17) в `apps/backend`, точные версии; оба старше кулдауна 7 дней (ADR-005). `@types/pg` не назван в ADR-092 п. 1. `@bf/db-utils` - зависимость `apps/backend` (workspace). `drizzle-orm` и `drizzle-kit` приходят с PR2.
3. **Секреты Job** (код чарта - DEPLOY-2). Job читает вход `doadmin` (`DB_ADMIN_*`) из секрета `migrator`; пароли `bf_backend` и `bf_debezium` - по одному ключу `secretKeyRef`: из `backend-secrets` (`DB_PASSWORD`) и из секрета Debezium (`optional`, пока его нет). **Заменяет** часть ADR-061 п. 2 («Job читает только секрет `migrator`») и тест «строка `doadmin` не встречается в чарте» из ADR-061 п. 6; новую формулировку теста пишет DEPLOY-2.
4. **Пароль не задан.** Нет `BOOTSTRAP_PASSWORD_BF_DEBEZIUM` (пусто или отсутствует) - роль создаётся или остаётся без пароля (войти нельзя), в вывод одна строка с именем роли и именем переменной, bootstrap не падает. Нет пароля `bf_backend` или `bf_migrator` - отказ до подключения, в сообщении только имена переменных. **Уточняет** ADR-091 п. 4.
5. **Повтор.** Пароль ставится на каждом прогоне (так работает ротация, ADR-091 п. 4). «Второй прогон ничего не меняет» проверяется по атрибутам, членствам, владельцам, ACL и правам по умолчанию; тест проверяет и вход тем же паролем после второго прогона. **Уточняет** ADR-091 Confirmation.
6. **Передача хеша.** Пароли ставит последний шаг bootstrap в коде Node, не SQL-файл: одна транзакция на все роли; SCRAM-SHA-256 (`crypto.pbkdf2`, 4096 итераций, случайная соль, байты UTF-8 без SASLprep, как шлёт драйвер) идёт bind-параметром в `set_config(..., true)`, команду собирает база (`DO`-блок, `format('ALTER ROLE %I PASSWORD %L', ...)`). Блок перевыбрасывает сбой без текста запроса. Файлы `database/bootstrap/*.sql` паролей не содержат. Ошибка пароля - только имя роли и SQLSTATE; ошибка файла - имя файла, SQLSTATE и первая строка сообщения сервера; ошибка соединения - код (`ECONNREFUSED`, `28P01`). Тест проверяет путь ошибки: хеш и пароль не попадают в вывод, argv, сообщение и журнал сервера. **Уточняет** ADR-091 п. 4.
7. **Имена переменных.** Вход `doadmin`: `DB_ADMIN_HOST`, `DB_ADMIN_PORT`, `DB_ADMIN_NAME`, `DB_ADMIN_SSL_MODE`, `DB_ADMIN_USER`, `DB_ADMIN_PASSWORD`, необязательный `DB_ADMIN_SSL_CA_FILE`; схемы нет. `readDbConfig(env, { prefix: 'DB_ADMIN', schema: false })` читает набор по тем же правилам; `buildConnectionUrl` принимает конфиг без схемы и роль (`-c role=<роль>`). Пароли ролей: `bf_migrator` - `DB_PASSWORD` набора `DB_*`, `bf_backend` - `BOOTSTRAP_PASSWORD_BF_BACKEND`, `bf_debezium` - `BOOTSTRAP_PASSWORD_BF_DEBEZIUM`. Строки подключения в окружении по-прежнему нет. **Дополняет** ADR-061 (набор полей в п. 3 и 4).
8. **Живая `bfdb`.** Bootstrap сводит существующее состояние к цели: схема `app`, затем база передаются роли `bf`, если владелец другой (схема раньше базы: `ALTER SCHEMA ... OWNER` требует CREATE на базе у входа, которого после смены владельца нет); снимаются права по умолчанию `FOR ROLE bf_migrator` в `app`, `CREATE` на базе у `bf_migrator` и `search_path` роли `bf_migrator` в базе (`ALTER ROLE ... IN DATABASE ... RESET search_path`). `db:bootstrap:test` применяет перенесённые в фикстуры `database/roles/01-03` как на живой `bfdb`, затем bootstrap дважды, и состояние совпадает с чистым случаем и с кластером без старых ролей. **Уточняет** ADR-091 п. 3.
9. **`doadmin` и `bf`.** `GRANT bf TO doadmin WITH SET TRUE, INHERIT FALSE` - постоянно: `doadmin` действует за `bf` только явным `SET ROLE`. Первый файл проверяет у входа CREATEROLE, REPLICATION и CREATEDB и ADMIN OPTION на старых ролях, которые ещё предстоит переименовать; отказывает сообщением с названием недостающего. `CONNECT` на базу для `doadmin` выдаётся явно после смены владельца, чтобы второй прогон вошёл. **Дополняет** ADR-091 п. 3 и п. 5 (CREATEDB).
10. **Объём bootstrap.** Кроме ADR-091 п. 3: схема `migrations` (владелец `bf`, никому не выдана); `bf_monitor` - `CONNECT` на базу и `pg_monitor`, а при отказе (`permission denied to grant role`, как на DO) - те его части, что выдаются (`pg_read_all_stats`, `pg_read_all_settings`, `pg_stat_scan_tables`), как делал `03-as-doadmin-monitor.sql`; `REVOKE ALL ON DATABASE <база> FROM PUBLIC` и `REVOKE CREATE ON SCHEMA public FROM PUBLIC`. Роль, которой нет, создаётся: `bf_monitor` без пароля. Атрибуты роли меняются, только если отличаются (пустой `ALTER ROLE` требует права его менять); SUPERUSER и BYPASSRLS не называются, их наличие - отказ. Схему `debezium` и права на объекты CDC bootstrap не делает: это миграции PR2 (ADR-093 п. 4). Пароль `bf_monitor` bootstrap не трогает (ADR-091 п. 4). **Уточняет** ADR-091 п. 3.
11. **Локальная среда и CI.** Init Postgres (`deploy/local/postgres/init`) создаёт `doadmin` (CREATEROLE, CREATEDB, REPLICATION, BYPASSRLS как на DO) и роли `migrator`, `app`, `monitor` с `GRANT ... TO doadmin WITH ADMIN OPTION, INHERIT TRUE, SET TRUE`; `wal_level=logical`. `pnpm local:up` = `docker compose up -d --wait`, затем `scripts/local-bootstrap.ts` запускает `pnpm db:bootstrap` с хоста на `bf_dev` и `bf_test`; CI вызывает ту же команду. Пароли локально - `bf_local_only` в `scripts/local-bootstrap.ts`, `compose.yaml` и `ci.yml`, не секреты. Init идёт на пустом томе: после правки `pnpm local:reset`. **Уточняет** ADR-091 п. 5.
12. **e2e.** `pnpm test:e2e` (локально и в CI) идёт под `bf_migrator`; `@bf/test-db` ставит `role=bf` в параметрах старта соединения пула (`options: -c role=bf`, проверено на PostgreSQL 18: параметр принимается и действует с первого оператора, без права SET отказ при входе). Роль DDL скрипта миграций `bf_test` (SCHEMA-2) - `bf_migrator` с `role=bf`. Тесты поведения приложения идут под `bf_backend`. **Заменяет** ADR-079 п. 3 (`DB_USER=migrator`), ADR-071 п. 5 (роль DDL), ADR-053 п. 8 (имена ролей `migrator` и `app`).
13. **Старые файлы.** Удалены `database/roles/01-03`, `scripts/db-roles.test.ts`, скрипт `db:roles:test` и его шаг CI; содержимое файлов - фикстуры `scripts/fixtures/bfdb-after-old-roles/`. Новый `pnpm db:bootstrap:test` (Docker, `node --test`) идёт в CI вместо них. `scripts/check-migrations.ts` строит модель через bootstrap этого checkout; миграции идут под `bf_migrator` с `PGOPTIONS=-c role=bf -c search_path=app`; перевод на журнал drizzle - PR2. **Заменяет** ADR-079 п. 2 (init с файлами ролей) и п. 4 (модель проверки миграций).

## Consequences

- Positive: bootstrap проверен на PostgreSQL 18.6 в Docker до выката: чистый кластер, кластер с платформенными ролями и состояние после `01-03` приходят к одному состоянию.
- Positive: локальная среда и CI проходят то же переименование и ту же смену владельца, что `bfdb`.
- Positive: пароль не попадает ни в SQL-файл, ни в argv, ни в сообщение об ошибке.
- Negative: `doadmin` постоянно член `bf` с SET: утечка пароля `doadmin` даёт и роль владельца.
- Negative: bind-параметры `set_config` попадают в журнал сервера при `log_statement=all` и у запроса дольше `log_min_duration_statement` (1 с на DO); сейчас не включено.
- Negative: `bf_migrator` не имеет USAGE на схему `migrations`: раннер PR2 пишет в историю через `SET ROLE bf`.
- Negative: не проверено на DO: смена владельца базы и схемы, переименование ролей, `pg_monitor`. Доказывает Job в DEPLOY-2.
- Follow-ups: DEPLOY-2 (чарт: `secretKeyRef`, тест вместо «`doadmin` не встречается», `DB_USER` приложений, `user` в `deploy/argocd/postgres-exporter.yaml`, `CONNECTION LIMIT`); CDC-1 PR2 (раннер, миграции, перевод `check-migrations` на журнал); локальный том создаётся заново (`pnpm local:reset`).

## Confirmation

- `pnpm db:bootstrap:test`: два прогона, состояние после `01-03`, кластер без старых ролей, отказы по CREATEROLE, REPLICATION, CREATEDB и по ADMIN на старой роли, пароль не задан, ротация, вход по хешу, нет пароля и хеша в выводе, argv и журнале сервера (путь ошибки тоже).
- `pnpm test` (`@bf/db-utils`, юнит-тесты `apps/backend/scripts`), `pnpm test:e2e` под `bf_migrator`, `pnpm migrations:test`, `pnpm image:check lint`, `pnpm deps` и `pnpm deps:test`.
- Образ backend: `node scripts/db/bootstrap.ts` запускается без `pnpm`.

## Revisit when

- Первый запуск на `bfdb` (DEPLOY-2) упал на смене владельца базы или схемы, переименовании ролей или выдаче `pg_monitor`.
- DO поставит пул или прокси перед базой, не принимающий параметр `role` при старте: тогда `SET ROLE bf` на событии `connect` пула.
- На сервере включено `log_statement=all`.

## Related

ADR-005, ADR-053 (п. 8 заменён), ADR-061 (п. 2 в части и п. 6 в части заменены, набор полей дополнен), ADR-071 (п. 5 заменён), ADR-079 (п. 2-4 заменены), ADR-091 (п. 3-5 уточнены), ADR-092, ADR-093; backlog CDC-1, DEPLOY-2, SCHEMA-2.
