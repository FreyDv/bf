# ADR-019: Миграции

| | |
| --- | --- |
| **Status** | Accepted |
| **Date** | 2026-12-03 |
| **Author** | владелец |
| **Decided by** | владелец, 2026-11-06..23 и 2026-12-03: «все что мы создаем в DB должно идти через миграции»; SQL - из TypeScript-схемы; 2026-12-04: «пусть раннер создаёт app» |
| **Tags** | database, migrations, dependencies |

## Context
- `migrate()` из `drizzle-orm` 0.45.4 пропускает поздно слитый ранний файл, не сверяет хеш, применяет всё одной транзакцией, без блокировки.
- `drizzle-kit 0.31.11`: `check` ловит две ветки от одного снимка; `export --sql` даёт полный DDL; `pgSchema` пишет `CREATE SCHEMA` без `IF NOT EXISTS`.
- Postgres не выполняет `CONCURRENTLY` и создание логического слота внутри транзакции с записью; индекс без `CONCURRENTLY` блокирует запись.
- Один логин `doadmin` (ADR-018) может создать слот.

## Options considered
| Развилка | Выбрано | Отклонено и почему |
| --- | --- | --- |
| Версия | drizzle-orm 0.45.4 + drizzle-kit 0.31.11 | 1.0.0-rc: кандидат, ломает `packages/query-filter` |
| Применение | свой раннер | `migrate()` drizzle: пропуск, нет хеша и блокировки |
| Без транзакции | суффикс `.nTx.sql` | директива-комментарий: не видна в списке; отдельная папка: два порядка |
| Повторяемый шаг | SQL-файл | event trigger: нужен суперпользователь |
| R24 | DDL из `drizzle-kit export` | DDL руками; исключение из R24 |
| Объекты базы | только миграциями | руками; слот создаёт Debezium - отклонено владельцем |

## Decision
### Правила
1. Только вперёд, файлов `down` нет; откат - новая миграция; применённый файл не правится и не удаляется.
2. Опасное изменение - в два шага (расширить, затем сузить): прежняя версия приложения работает с новой схемой.
3. Все объекты базы (схемы, таблицы, `REPLICA IDENTITY`, слот, публикация) создают только миграции её приложения: `mal` - `apps/malfbe/migrations/`, `cp` - `apps/cpbe/migrations/`; у каждой базы своя история миграций. Сами базы создаёт владелец (ADR-018 п. 4).
4. Исключение - схема `app`: её создаёт раннер (`CREATE SCHEMA IF NOT EXISTS app` до миграций, п. 15), не миграция; в новой базе руками ничего не создаётся (владелец, 2026-12-04).
5. Миграции не создают ролей, не выдают прав, не ставят паролей (ADR-018).
6. Таблицы приложения - в `app`; в `public` только `cdc_heartbeat` (ADR-021).
7. Применяет Job при деплое (ADR-026) под `doadmin`; агент на живую базу не применяет (красный флаг 1).

### Схема и генерация
8. `apps/malfbe`, `apps/cpbe`: `drizzle-orm` 0.45.4, `drizzle-kit` 0.31.11, `pg` 8.23.1, `@types/pg` 8.23.1, точные версии (ADR-006).
9. Схема - `*.persistence-model.ts` (модули - `infrastructure/`, служебные - `apps/<backend>/src/db/schema/`); конфиг `apps/<backend>/drizzle.config.ts`.
10. `pnpm db:generate:<backend> --name=<имя>` (`malfbe`, `cpbe`); сгенерированный файл не правится. Слот, данные - `drizzle-kit generate --custom`, SQL руками.
11. Единственная правка сгенерированного: из первой миграции убран `CREATE SCHEMA "app"` (п. 4).
12. R24: `pnpm db:schema` пишет `database/schema/<имя>.sql` (`drizzle-kit export --sql`) с первой строкой `-- pair: <файл.ts>`; `.ts` ссылается обратно; проверяет `scripts/schema-pair.mjs`.
13. Восстановление с нуля: базы `mal`, `cp` у `doadmin`, `database/schema/` (схему `app` файл создаёт с `IF NOT EXISTS`), повторяемый шаг.

### Раннер
14. `pnpm db:migrate:<backend>` - `apps/<backend>/scripts/migrate.ts` (`pg`, `@bf/db-utils`, `search_path=public`).
15. `pg_advisory_lock` на прогон: второй раннер ждёт. История - `migrations.history (name, sha256, applied_at)`; схемы `app` (п. 4) и `migrations` (вне публикации) создаёт раннер.
16. Порядок - `meta/_journal.json`. В истории с другим sha256 - стоп; с тем же - пропуск; нет - применить и записать.
17. Обычный файл - одна транзакция: операторы по `--> statement-breakpoint` и запись в историю.
18. `*.nTx.sql` - ровно один оператор без транзакции: `CREATE [UNIQUE] INDEX CONCURRENTLY`, `DROP INDEX CONCURRENTLY`, `REINDEX ... CONCURRENTLY` или `pg_create_logical_replication_slot`. `CONCURRENTLY` в другом файле запрещён.
19. Упавший `CONCURRENTLY` оставляет индекс `INVALID`: повтор - новая миграция (`DROP INDEX CONCURRENTLY IF EXISTS`, затем построение).
20. После миграций каждого прогона - `migrations/repeatable/*.sql`, каждый одной транзакцией, без хеша; меняет только отличающееся (ADR-021).
21. Node запускает `scripts/*.ts` без сборки (стираемый TypeScript); `apps/<backend>/Dockerfile` кладёт `scripts` и `migrations` в образ.

### Проверка
22. `pnpm migrations:check` (`scripts/check-migrations.ts`): правила п. 1 и 18, журнал равен файлам, `drizzle-kit generate` не создаёт файлов, `check` проходит, `database/schema/` равна `pnpm db:schema`.
23. Затем на чистом Postgres как `bfdb` (`doadmin` не суперпользователь, `wal_level=logical`): миграции базовой ветки, PR, повторный прогон ничего не применяет. Шаг CI - ADR-024.

## Consequences
- Плюс: схема описана один раз; всё в базе - история в git, ручных шагов нет.
- Плюс: файл и история сверяются по хешу; два Job не идут одновременно.
- Минус: ~300 строк раннера - наш код; откат требует дисциплины двух шагов; файл `.nTx.sql` не откатывается.
- Минус: две ветки с миграцией конфликтуют в `meta/_journal.json` - вторая перегенерирует после rebase.

## Confirmation
- `pnpm migrations:check`, `pnpm migrations:test` (`scripts/check-migrations.test.ts`), `apps/<backend>/scripts/migrate.test.ts`.
- `node scripts/schema-pair.mjs --block` (R24).
- Ревью: новый объект базы - только файлом в `apps/<backend>/migrations/`; опасное изменение - в два шага.

## Revisit when
- Вышла стабильная Drizzle 1.0 и прошла кулдаун, или drizzle-kit научился транзакции на файл, хешу и блокировке.
- Нужен другой оператор вне транзакции (`VACUUM`, `ALTER TYPE ... ADD VALUE`).
- Появился второй кластер базы или второй логин.

## Related
- ADR-006, ADR-018, ADR-021, ADR-024, ADR-026, ADR-029; R24; backlog SCHEMA-2.
