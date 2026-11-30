# ADR-091: Роли базы: владелец `bf`, имена `bf_*`, bootstrap под `doadmin` при каждом деплое, пароли SCRAM из SealedSecret

| | |
| --- | --- |
| **Status** | Accepted |
| **Date** | 2026-11-23 |
| **Author** | владелец |
| **Decided by** | владелец, в чате 2026-11-20..23: «Владелец bf NOLOGIN, migrator ... получает SET ROLE bf»; «роли должн создавать только Bootstrap под doadmin а CONNECT, REPLICATION; ... migrator только DDL»; «Переименовать роли в bf_backend, bf_migrator, bf_debezium, bf_monitor. ДА»; «Автоматически, Job при деплое»; «дать bf_migrator REPLICATION»; «ALTER ROLE migrator RENAME TO bf_migrator в bootstrap»; «А с хешем SCRAM, да»; bootstrap - первый шаг раннера (вариант «В»); «все три пароля из SealedSecret»; схема `app` - за bootstrap («А») |
| **Tags** | database, security, migrations |

## Context

- ADR-088 п. 2-5: роли создают миграции под `migrator`, которому владелец вручную выдаёт CREATEROLE и REPLICATION (файл 04). Объекты принадлежат `migrator` (ADR-053 п. 1, 3).
- Владелец пересмотрел модель: роли и права - отдельно от миграций, у роли миграций только DDL, объекты принадлежат роли без входа.
- `bfdb` (запрос владельца 2026-11-20, только чтение): `doadmin` - член `migrator`, `app`, `monitor` с ADMIN, INHERIT и SET; значит, может их переименовать и менять атрибуты.
- PostgreSQL 18: атрибут REPLICATION через `SET ROLE` не передаётся; `ALTER ROLE ... PASSWORD` принимает готовый хеш SCRAM и хранит его как есть; `ALTER ROLE ... RENAME` сохраняет пароль SCRAM.

## Options considered

| Развилка | Выбрано | Отклонено |
|---|---|---|
| Владелец объектов | роль `bf` без входа; `bf_migrator` работает через `SET ROLE bf` | `migrator` (ADR-053 п. 1): утечка пароля входа = владелец всего |
| Кто создаёт роли | bootstrap под `doadmin` | миграции под ролью с CREATEROLE (ADR-088 п. 2-4) |
| Когда | Job при каждом деплое | файлы, которые владелец применяет руками (ADR-078 п. 5) |
| Чем | первый шаг нашего раннера, своё подключение `doadmin` | `psql` в отдельном Job: второй образ, хеш SCRAM не посчитать; внутри миграций: смешение прав |
| Пароли | хеш SCRAM, считает Node, для `bf_backend`, `bf_migrator`, `bf_debezium` | открытый пароль: может попасть в журнал сервера; только `bf_debezium`: два способа ротации |
| Старые роли | `ALTER ROLE ... RENAME` | новые роли и перенос прав: смена паролей у всех клиентов |

## Decision

1. **Роли.**

   | Роль | Атрибуты | Назначение |
   |---|---|---|
   | `bf` | NOLOGIN | владелец базы `bf`, схем `app`, `debezium`, `migrations` и всех объектов |
   | `bf_migrator` | LOGIN, REPLICATION; член `bf` с SET, без INHERIT | DDL через `SET ROLE bf`; слот - сам, без `SET ROLE` |
   | `bf_backend` | LOGIN | DML по правам по умолчанию `bf` в `app` |
   | `bf_debezium` | LOGIN, REPLICATION | права ADR-089 п. 9 |
   | `bf_monitor` | LOGIN | как `monitor` (`database/roles/03-as-doadmin-monitor.sql`) |

   Ни у одной нет SUPERUSER, CREATEROLE, CREATEDB, BYPASSRLS. **Заменяет** ADR-053 п. 1 и п. 3 (владелец - `bf`, не `migrator`), ADR-088 п. 3 и п. 4.
2. **Переименование.** `migrator` → `bf_migrator`, `app` → `bf_backend`, `monitor` → `bf_monitor`, только если старая роль есть, а новой нет.
3. **Bootstrap** - файлы `database/bootstrap/NN-*.sql`, первый шаг команды `pnpm db:migrate` (ADR-092) на отдельном подключении `doadmin`. Выполняется при каждом запуске, каждый файл - одной транзакцией, повтор ничего не меняет. Делает: роли и переименования (п. 1-2), CONNECT на базу, передачу базы `bf` роли `bf`, схему `app` (`CREATE SCHEMA IF NOT EXISTS`, владелец `bf`, USAGE для `bf_backend` и `bf_debezium`, права по умолчанию `bf` в `app`), пароли (п. 4). Сбой - миграции не запускаются. Первый файл отказывает с понятным сообщением, если у `doadmin` нет CREATEROLE, REPLICATION или права менять старые роли. **Заменяет** `database/roles/01-03` и ADR-078 п. 2-5, ADR-088 п. 2 (файл 04 не нужен).
4. **Пароли.** Хеш SCRAM-SHA-256 для `bf_backend`, `bf_migrator`, `bf_debezium` считает Node (`crypto.pbkdf2`, 4096 итераций, случайная соль) из пароля в SealedSecret того приложения, которое им входит; в базу уходит только хеш, в вывод и argv - ничего. Ротация - перезапечатать (`pnpm secrets:seal`, ADR-060) и выкатить. Пароль `bf_monitor` bootstrap не трогает. Пароль `doadmin` - в SealedSecret Job миграций. **Заменяет** ADR-053 п. 1 («`doadmin` в кластере не живёт») и п. 4, ADR-088 п. 5.
5. **Локальная среда и CI** повторяют модель `bfdb`: суперпользователь создаёт `doadmin` с CREATEROLE и REPLICATION и старые роли с `GRANT ... TO doadmin WITH ADMIN OPTION, INHERIT TRUE, SET TRUE`; дальше - тот же bootstrap. Postgres с `wal_level=logical`.

## Consequences

- Positive: пароль `bf_backend` не даёт DDL, пароль `bf_migrator` не даёт создавать роли; права описаны в git и применяются сами.
- Positive: одна ротация для трёх паролей.
- Negative: Job миграций держит пароль `doadmin` - самый сильный секрет кластера.
- Negative: сброс пароля в панели DO перезапишет следующий деплой.
- Negative: переименование ломает вход по старому имени; `DB_USER` приложения и `user` в `deploy/argocd/postgres-exporter.yaml` меняются в том же выкате, что включает Job (DEPLOY-2).

## Confirmation

- `pnpm db:bootstrap:test` (новый, на модели `bfdb` в Docker): два прогона подряд, второй ничего не меняет; атрибуты и членства по п. 1; отказ без прав у `doadmin`; хеш пароля проходит вход.
- Тест: пароль не попадает в вывод и argv.

## Revisit when

- Файл отказа (п. 3) сработал на `bfdb`.
- DO даёт суперпользователя или запрещает переименование своих ролей.

## Related

ADR-094 (п. 3-5 уточнены), ADR-053 (п. 1, 3, 4 заменены), ADR-060, ADR-078 (п. 2-5 заменены), ADR-088 (п. 2-5 заменены), ADR-089, ADR-092, ADR-093.
