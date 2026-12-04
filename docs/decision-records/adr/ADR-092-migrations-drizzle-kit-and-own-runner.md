# ADR-092: Миграции: SQL генерирует drizzle-kit из TypeScript, применяет наш раннер

| | |
| --- | --- |
| **Status** | Accepted |
| **Date** | 2026-11-23 |
| **Author** | владелец |
| **Decided by** | владелец, в чате 2026-11-21..23: «я бы хотел использовать drizzle»; «что бы миграции SQL генерировались базируясь на Typescript schemah»; остаться на 0.45.4 - «Да»; «Суффикс через имя тольео суфикс 'nTx'»; повторяемый шаг - SQL-файл («A»); R24 через `drizzle-kit export` («A»); владелец 2026-12-03: один кред для всех, без ролей |
| **Tags** | database, migrations, dependencies |

## Context

- ADR-013: слой запросов - Drizzle; drizzle-kit и пара R24 ждали первую таблицу (SCHEMA-2). Миграции - ручные `.sql`, контракт - `psql --single-transaction` (ADR-036 п. 5, `scripts/check-migrations.ts`).
- `migrate()` из `drizzle-orm` 0.45.4: применяет только файлы новее последнего применённого (поздно слитый ранний файл пропускается молча), хеш не сверяет, все новые файлы - одной транзакцией, без блокировки. В 1.0.0-rc.5 исправлен только пропуск; `1.0.0-beta.2` как версии нет (только сборки `beta.2-<hash>`).
- `drizzle-kit 0.31.11` (`bin.cjs`): имя `--name` идёт в файл как есть; номер - из журнала; `check` проверяет цепочку снимков и ловит две ветки от одного снимка; `export --sql` выдаёт полный DDL схемы; для `pgSchema` пишет `CREATE SCHEMA` без `IF NOT EXISTS`.

## Options considered

| Развилка | Выбрано | Отклонено |
|---|---|---|
| Версия | `drizzle-orm` 0.45.4 + `drizzle-kit` 0.31.11 | 1.0.0-rc.5: кандидат, ломает `packages/query-filter`, одна транзакция остаётся; `beta.2`: нет версии |
| Применение | наш раннер | `migrate()` из `drizzle-orm`: пропуск, нет хеша, одна транзакция, нет блокировки |
| Без транзакции | суффикс `.nTx.sql` через `--name` | комментарий в первой строке (отклонён ещё ADR-075); отдельная папка - два порядка |
| Повторяемый шаг | SQL-файл | код TypeScript; event trigger - нужен суперпользователь |
| R24 | DDL из `drizzle-kit export` | исключение из R24; DDL руками |

## Decision

1. **Зависимости** `apps/backend`: `drizzle-orm@0.45.4`, `drizzle-kit@0.31.11` (dev), `pg@8.23.1` (опубликован 2026-09-30), `@types/pg@8.23.1` (dev, опубликован 2026-08-17), `@bf/db-utils` (workspace); точные версии, кулдаун ADR-005.
2. **Схема** - TypeScript: таблицы модулей в `infrastructure/*.persistence-model.ts` (INF-5), служебные - `apps/backend/src/db/schema/`. Конфиг - `apps/backend/drizzle.config.ts`, `out: apps/backend/migrations` (ADR-036 п. 5).
3. **Генерация.** `pnpm db:generate --name=<имя>` (`drizzle-kit generate`); сгенерированный файл не правится. Что drizzle-kit не умеет (GRANT, REVOKE, слот, данные) - `drizzle-kit generate --custom --name=<имя>`, SQL пишется руками. Исключение одно: из первой миграции убирается `CREATE SCHEMA "app"`: схема уже есть на bfdb, в локальной среде и в контейнере проверки миграций (drizzle-kit пишет её без `IF NOT EXISTS`).
4. **Раннер** `pnpm db:migrate` (`apps/backend/scripts/migrate.ts`, `pg`), его запускает Job под `doadmin` (ADR-053 п. 1), без шагов до него:
   1. `pg_advisory_lock`; таблица `migrations.history (name, sha256, applied_at)` в схеме `migrations` (создаёт раннер, владелец `doadmin`, вне публикации);
   2. файлы по порядку `meta/_journal.json`: в истории с другим sha256 - стоп с ошибкой; в истории с тем же - пропуск; нет в истории - применить и записать;
   3. обычный файл: `BEGIN;` операторы (разбиты по `--> statement-breakpoint`), запись в историю, `COMMIT` - транзакция на файл;
   4. `*.nTx.sql`: один оператор без транзакции, затем запись в историю;
   5. повторяемый шаг `apps/backend/migrations/repeatable/publication.sql` - одной транзакцией, хеш не хранится; состав публикации и `REPLICA IDENTITY` (ADR-089 п. 2-3) меняет только там, где отличается.

   Упаковка: код - `apps/backend/scripts/`; Node 26 запускает `.ts` без сборки (только стираемый TypeScript, `import type`, `.ts` в относительных импортах); `apps/backend/Dockerfile` кладёт `apps/backend/scripts` в runtime-образ (юнит-тесты скриптов исключает `.dockerignore`); `apps/backend/tsconfig.json` и `vitest.config.ts` включают `scripts`, `tsconfig.build.json` их не собирает. Подключение - `@bf/db-utils` (набор `DB_*`, ADR-061).
5. **`*.nTx.sql`** - один оператор: `CREATE [UNIQUE] INDEX CONCURRENTLY`, `DROP INDEX CONCURRENTLY`, `REINDEX ... CONCURRENTLY` или создание логического слота. **Заменяет** ADR-075 п. 1 (суффикс `.no-transaction.sql` и список операторов) и п. 2 (`psql`).
6. **R24.** `pnpm db:schema` пишет `database/schema/<имя>.sql` командой `drizzle-kit export --sql` из каждого файла схемы; первая строка - `-- pair: <файл.ts>`, файл `.ts` ссылается обратно; `scripts/schema-pair.mjs` проверяет пару. Восстановление с нуля: база `bf` и схема `app` у `doadmin` (ADR-053 п. 2), `database/schema/`, повторяемый шаг.
7. **`pnpm migrations:check`** (`scripts/check-migrations.ts` переделывается под журнал): `drizzle-kit generate` не создаёт новых файлов; `drizzle-kit check` проходит; `database/schema/` равна выводу `export`; файлы `main` не правятся и не удаляются; `*.nTx.sql` по п. 5; два прогона раннера на чистом Postgres с `doadmin` и схемой `app`, как на `bfdb` (ADR-033 п. 3), второй ничего не меняет. **Заменяет** ADR-036 п. 5 в части `psql --single-transaction` и каталога без журнала.

## Consequences

- Positive: схема описана один раз; SQL, DDL R24 и типы запросов берутся из неё.
- Positive: файл миграции и история сверяются по хешу; два Job не идут одновременно; слот и `CONCURRENTLY` - обычные миграции.
- Negative: около 300 строк раннера с тестами - наш код.
- Negative: две ветки с новой миграцией конфликтуют в `meta/_journal.json`; вторая перегенерирует свою после rebase.
- Negative: переход на Drizzle 1.0 - отдельная работа (формат папок, RQBv2).

## Confirmation

`pnpm migrations:check` и `pnpm migrations:test` (п. 7), тесты раннера: изменённый применённый файл - отказ; два параллельных запуска - второй ждёт; `.nTx.sql` с двумя операторами - отказ.

## Revisit when

- Вышла стабильная Drizzle 1.0 (не rc) и прошла кулдаун.
- drizzle-kit научился транзакции на файл, хешу и блокировке.

## Related

ADR-005, ADR-013, ADR-033, ADR-036 (п. 5 в части заменён), ADR-053, ADR-061, ADR-075 (п. 1-2 заменены), ADR-088 (п. 5: место шага), ADR-089, ADR-093; R24.
