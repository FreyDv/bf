# ADR-015: Линт, формат и тесты

| | |
| --- | --- |
| **Status** | Accepted |
| **Date** | 2026-12-04 |
| **Author** | владелец; агент |
| **Decided by** | владелец (ESLint type-aware, Prettier, Vitest); уровни, файлы и тестовая БД - агент по поручению владельца (ADR-005) |
| **Tags** | tooling, lint, test, database |

## Context
- Путь стандарта - Biome, а у него нет type-aware правил; владелец хочет ESLint с типами и Prettier.
- esbuild в Vitest не выдаёт `emitDecoratorMetadata`, нужный Nest (ADR-009).
- R7 требует названных уровней тестов, места их запуска и обязательных путей; форма задана TST-1..5, QRY-18.
- Поведенческий тест поднимает роутер и доходит до infrastructure, доменный тест импортирует `vitest`: без записанного отступления это нарушения DEP-2 и DEP-3.
- Тестовые базы `mal_test` и `cp_test` (ADR-029) на один логин `doadmin` (ADR-018); у пакета фильтров нет своих миграций.

## Options considered
| Развилка | Выбрано | Отклонено и почему |
| --- | --- | --- |
| Линт и формат | ESLint type-aware + Prettier | Biome: нет типовых правил |
| Уровни и скрипты | три уровня TST-2 на `test` и `test:e2e` | третий скрипт `test:integration`: лишний шаг CI без потребителя |
| Где файлы теста | рядом со срезом | зеркальное дерево `test/`: разносит то, что меняется вместе (STR-3) |
| Изоляция тестовой базы | общая БД, файлы по очереди; схема на файл для пакета без миграций | БД из шаблона на воркер: скрипт без потребителя |
| Type-level тесты | `expectTypeOf` и `@ts-expect-error`, доказывает `tsc` | режим `typecheck` Vitest, `tsd`: конфиг или зависимость |
| Обязательные пути | категории без порога | порог покрытия: провайдер-зависимость, тест ради цифры |
| Тесты frontend | нет до спеки с критерием в интерфейсе | Playwright или Testing Library сейчас: зависимость без страниц |

## Decision
### Инструменты
1. Линтер - ESLint flat config, `recommendedTypeChecked` typescript-eslint; общие конфиги `@bf/config/eslint` (`base`, `nest`, `next`, `package-root.js`).
2. Формат - Prettier (`@bf/config/prettier`, `pnpm format:check`); правил формата в ESLint нет (`eslint-config-prettier`); Biome не используется.
3. Тесты в `apps/` и `packages/` - Vitest; Nest - пресеты `@bf/config/vitest` на SWC (`unplugin-swc`, метаданные декораторов).
4. Наборы гардов репозитория (`pnpm deps:test`, `charts:test`, `migrations:test` и прочие `*:test` корня) - `node:test`, только в `scripts/`; это не уровни TST-2. Исключение - проверка доставки CDC `apps/<backend>/test-cdc/` (`pnpm cdc:test:<backend>`, ADR-021 п. 25): `node:test`, вне `test:e2e`, потому что ей нужен Debezium из compose, а не только Postgres и NATS.
5. `contracts:check`, `deps`, `charts`, `migrations:check`, `image:check` - проверки CI, не тесты.

### Уровни
6. Доменный unit, use case с in-memory дублями, type-level и контрактные - скрипт `test`, файл `<имя>.test.ts`, без Docker.
7. Поведенческий через driving adapter на тестовой базе своего продукта (`mal_test`, `cp_test`) и NATS, фильтры на Postgres (QRY-18) - `test:e2e`, файл `<имя>.e2e.test.ts`.
8. Признак: нужен Postgres или NATS - это `test:e2e`, и пакет определяет свой `test:e2e`; синтетических e2e нет.
9. Type-level: `expectTypeOf` и `@ts-expect-error` в обычных `*.test.ts`; доказывает `tsc` в `pnpm typecheck`, не `vitest run`.
10. `nestVitest` - `src/**/*.test.ts` без `*.e2e.test.ts`; `nestVitestE2e` - только `*.e2e.test.ts`, файлы по очереди, таймауты 20 с; пакет без декораторов - обычный Vitest и свой `vitest.e2e.config.ts`.
11. `test:e2e` идёт `turbo run test:e2e --concurrency=1` (корень и CI): один пакет за раз на тестовой базе.
12. Frontend: компонентного и браузерного уровня нет, `test` с `--passWithNoTests` (TEST-4).

### Файлы и границы
13. Тест лежит рядом с тем, что проверяет (TST-4); папки `test/` в приложении нет; пакет без срезов держит в `test/` фикстуры и e2e (`packages/query-filter/test/`).
14. In-memory дубль порта (TST-5) - `<порт>.in-memory.ts` рядом с портом, без `vitest`; в образ не идёт (`exclude` в `apps/<backend>/tsconfig.build.json`); `@bf/kernel/testing` отгружается намеренно.
15. Отступление для `*.test.ts` и `*.e2e.test.ts`: `vitest` в `domain/` (DEP-3) и любой слой своего модуля (DEP-2); DEP-5, DEP-8, DEP-9 в силе; не-тест тест не импортирует (`tests-are-leaves`).

### Тестовая БД
16. `@bf/test-db` (`packages/test-db`, `dist`, `@bf/db-utils` + `pg`) - только `devDependency` и только из тестовых файлов (`test-db-only-from-tests`); отдаёт `pg.Pool`.
17. Защита TST-3 до первого запроса: `DB_NAME` содержит слово `test`, затем `current_database()` тоже (`assertTestDatabase`, `assertConnectedToTestDatabase`).
18. Пакет без своих миграций - схема на файл (`openTestSchema`); продукт - общая схема `DB_SCHEMA` в своей тестовой базе с настоящими миграциями (`openSharedTestDatabase`), строки убирает тест (TST-3).
19. Миграции к тестовой базе применяет раннер `pnpm db:migrate:<backend>` (ADR-019) после п. 17: корневым скриптом перед `test:e2e` backend и шагом CI между `Postgres and NATS` и `End-to-end tests` (SCHEMA-2).

### Обязательные пути и политики
20. `test:e2e` обязателен для денег, доступа, персональных данных, внешних контрактов (tRPC, интеграции), query с фильтром, отката транзакции без строк outbox (ADR-020).
21. Порога покрытия нет; какие пути модуля в категориях, называет спека; критерий без теста - находка `ddd-review` (TST-1).
22. Adversarial-тесты - с первой спекой, принимающей недоверенный ввод, или модулем разбора внешних данных (ADR-030).
23. Тест меняется в одном PR со спекой (R11); флаки-тест - в карантин со строкой бэклога, без бесконечного перезапуска.
24. Pre-commit Vitest не гоняет; на PR - затронутое, на `main` - всё; nightly и нагрузочных прогонов нет.

## Consequences
- Плюс: типовые правила ловят то, чего не видит Biome; «в каком скрипте тест» решает один признак.
- Плюс: одна защита TST-3 на все пакеты; продукт проверяется на настоящих миграциях.
- Минус: два инструмента вместо одного, CI дольше.
- Минус: `test:e2e` последовательно и по одному пакету - прогон растёт с числом файлов.
- Минус: type-level тесты видит только `pnpm typecheck`; «нужен Docker - `test:e2e`» и «критерий без теста» держит ревью.

## Confirmation
- Шаги CI: `Typecheck`, `Prettier`, `ESLint`, `Unit tests` до `Postgres and NATS`, `End-to-end tests` с `--concurrency=1`.
- `pnpm deps:test`: `tests-are-leaves`, `dep-3-domain-tests-only-vitest`, `test-db-only-from-tests`.
- `packages/test-db/src/test-db.test.ts`, `packages/test-db/src/test-db.e2e.test.ts`: отказ по имени, второй шаг, схемы.
- Ревью: `ddd-review` (AIP-6.7), `pre-pr-review`.

## Revisit when
- Biome получает type-aware правила или линт в CI дольше, чем приемлемо владельцу.
- Прогон `test:e2e` стал самым долгим шагом `ci`: БД из шаблона или схема на воркер, п. 11.
- Первый `test:e2e` backend на общей схеме: сверить п. 18-19 с кодом.
- Первая спека с критерием в интерфейсе (TEST-4) или с недоверенным вводом: п. 12, 22.
- Нужен coverage-провайдер или `tsd`: п. 9, 21.

## Related
- ADR-002, ADR-005, ADR-006, ADR-008, ADR-009, ADR-012, ADR-013, ADR-014, ADR-016, ADR-018, ADR-019, ADR-020, ADR-021, ADR-024, ADR-029, ADR-030.
- Backlog: TEST-4, SCHEMA-2.
