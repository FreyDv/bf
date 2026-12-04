# ADR-061: Подключение к БД: семь полей `DB_*` вместо `DATABASE_URL`, `@bf/db-utils`, один секрет и CA в чарте `app`

| | |
| --- | --- |
| **Status** | Accepted |
| **Date** | 2026-11-14 |
| **Author** | агент |
| **Decided by** | владелец, в чате 2026-11-14 (развилки CHART-5); владелец 2026-12-03: один кред для всех, без ролей |
| **Tags** | datastore, secrets, deploy, ssl |

## Context

- ADR-053: один логин `doadmin` для всех клиентов `bfdb`, CA DO в ConfigMap чарта, `verify-full` в production.
- Строка подключения `DATABASE_URL` одним значением (ADR-036 п. 4, ADR-051 п. 6): пароль внутри URL нужно кодировать, схему и CA в URL не передать, запечатанное целое значение не показывает, чего в нём не хватает.
- Владелец: `DATABASE_URL` «никогда не используй».
- Чарт `app` рисует главный секрет `<release>-secrets` и `extraSecrets` (ADR-060 п. 4).

## Options considered

| Развилка | Выбрано | Отклонено |
|---|---|---|
| Поля БД | семь переменных: `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_SCHEMA`, `DB_SSL_MODE`, `DB_USER`, `DB_PASSWORD` в секрете | `DATABASE_URL` (запрещено владельцем); часть полей в `env`, пароль в секрете (чарт не проверит полноту секрета) |
| Сборка URL и проверка | внутренний пакет `@bf/db-utils` без зависимостей: `readDbConfig`, `buildConnectionUrl` | код в каждом приложении; пакет в shared kernel (ENF-4, ADR-049) |
| Секреты БД | один: Deployment, CronJob и Job миграций читают `.env.production` | два секрета `migrator`/`app`: владелец - один кред (ADR-053) |
| CA | PEM в `dbCa.pem` значений приложения, ConfigMap, файл `/etc/bf/db-ca/ca.crt` | CA в `env` (многострочное, драйвер читает файл); ConfigMap вне чарта (мимо волн ADR-047) |

## Decision

1. **`extraSecrets`.** Чарт рисует каждую запись `extraSecrets.<name>.encryptedData` (форма `scripts/seal-secret.ts`, ADR-060 п. 4) как SealedSecret `<fullname>-<name>-secrets`, волна `-1`, строгая область. Запись без `encryptedData` не рисуется; подключается только по имени в `envFromSecrets`.
2. **Кто что читает.** Deployment, CronJob и Job миграций: главный секрет `<fullname>-secrets` (`apps/backend/.env.production`, логин `doadmin`) и `env`. Отдельного секрета Job нет; `.env.migrator.production` нет.
3. **Поля БД.** `DATABASE_URL` запрещён везде. Секрет БД несёт все семь полей; `DB_SSL_CA_FILE` необязателен и ставится чартом. Одного набора `DB_*` хватает всем процессам: второго набора переменных нет. Локально и в CI: `127.0.0.1`, `5432`, `bf_test`, `app`, `disable`, `doadmin`, `bf_local_only` (ADR-033 п. 3).
4. **`@bf/db-utils`.** `packages/db-utils`, без зависимостей выполнения. `readDbConfig(env)` читает и проверяет семь переменных и необязательный `DB_SSL_CA_FILE`: `DB_PORT` - целое 1-65535, `DB_SSL_MODE` - режим libpq; все отсутствующие и неверные имена - в одной ошибке, без значений. `DB_SCHEMA` - простой идентификатор (`^[A-Za-z_][A-Za-z0-9_]*$`). `buildConnectionUrl(config)` строит URL `postgres://`: пользователь и пароль в percent-encoding, `sslmode`, `sslrootcert` при наличии CA, схема как `options=-c search_path=<схема>` (пробел как `%20`). Домен и application его не импортируют: правило `db-utils-not-in-domain-or-application` в `.dependency-cruiser.mjs`, фикстуры в `pnpm deps:test`.
5. **CA.** PEM-текст в `dbCa.pem`; при заданном `dbCa.pem` чарт рисует ConfigMap `<fullname>-db-ca` на волне `-1`, монтирует его только для чтения файлом `/etc/bf/db-ca/ca.crt` в Deployment, CronJob и Job и ставит `DB_SSL_CA_FILE=/etc/bf/db-ca/ca.crt` во все три. Приложение без БД (frontend) ничего не задаёт.
6. **Отказы.** Чарт не рисуется, с сообщением без значений (только имена ключей), когда: `migration.enabled` без главного секрета или без `dbCa.pem`; секрет с хотя бы одним ключом `DB_*` без любого из семи, и тогда `dbCa.pem` тоже обязателен. С `migration.enabled` главный секрет - секрет БД по определению: семь полей обязательны.
7. **Перезапуск.** Аннотации пода Deployment: `checksum/secret` - хеш `encryptedData` главного секрета, `checksum/db-ca` - хеш `dbCa.pem`. У CronJob и Job контрольной суммы нет.
8. **Что заменяет.** Упоминания `DATABASE_URL` в ADR-036 п. 4 (`passThroughEnv`) и ADR-051 п. 6 (источник базы для `test:e2e`): теперь `DB_*`. Охранный скрипт `.claude/hooks/no-remote-db-writes.sh` (вендорный) и дайджесты в `docs/standards/**` слово `DATABASE_URL` сохраняют.

## Consequences

- Positive: нехватка поля или CA видна при `helm template`; пароль с любым символом не ломает URL; один секрет - одна ротация.
- Negative: смена пароля перезапускает Deployment (одна контрольная сумма на всех).
- Negative: если CA кластера DO сменится, `dbCa.pem` правится вручную (поды перезапускаются по `checksum/db-ca`).
- Follow-ups: DBSEC-8 (страж читает `DB_SSL_MODE` и `DB_SSL_CA_FILE` через `@bf/db-utils`).

## Confirmation

`pnpm charts:test`: Job и Deployment читают главный секрет, волны `-1` для SealedSecret и ConfigMap, Job на волне 0 хуком Sync, Deployment и CronJob на волне 1, каждый отказ, контрольные суммы, отсутствие `DATABASE_URL`; связка `scripts/seal-secret.ts` с подставным запечатывающим и чарта. `pnpm test` (юнит-тесты `@bf/db-utils`). `pnpm deps` и `pnpm deps:test`.

## Revisit when

- Первый реальный клиент БД покажет, что драйвер не читает `sslrootcert` из URL или иначе трактует `verify-full`.
- Понадобится второй логин БД (ADR-053, Revisit when): вернётся отдельный секрет на процесс.
- Хранилище секретов заменит SealedSecrets (ADR-020).

## Related

Заменяет упоминания `DATABASE_URL` в ADR-036 п. 4 и ADR-051 п. 6; исполняет ADR-053 пп. 4 и 5 и «Follow-ups» ADR-060; ADR-019, ADR-020, ADR-033, ADR-047, ADR-049; backlog CHART-5, DEPLOY-1, DBSEC-8.
