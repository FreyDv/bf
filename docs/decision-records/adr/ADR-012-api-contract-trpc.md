# ADR-012: Контракт API: tRPC, тип роутера, проверки файлов контракта

| | |
| --- | --- |
| **Status** | Accepted |
| **Date** | 2026-11-15 |
| **Author** | владелец; агент |
| **Decided by** | владелец (tRPC, `nestjs-trpc`, тип роутера во frontend); проверки файлов контракта - агент по поручению владельца (ADR-005) |
| **Tags** | api, contract, frontend, turborepo, ci |

## Context
- Frontend (ADR-010) и backend (ADR-009) на TypeScript; ChatGPT подключается через MCP и tRPC-клиентом не является.
- `nestjs-trpc` сам тип `AppRouter` не отдаёт: его пишет нативный CLI `nestjs-trpc generate` разбором `**/*.router.ts`.
- Два продукта (ADR-008): у каждого frontend свой backend и свой тип роутера (`malfe` - `malfbe`, `cpfe` - `cpbe`).
- Сгенерированный файл роутера в `packages/contracts/src/generated/` импортирует DTO backend по относительному пути; backend не зависимость contracts и frontend в графе Turborepo.
- Поэтому `turbo --affected` на правку одного DTO выбирает только свой backend, а хеш задач contracts и frontend без `inputs` правку не видит: зелёное из кеша.
- DTO компилируют две конфигурации: backend (`nest.json`) с `verbatimModuleSyntax: false`, contracts и frontend (`base.json`) с `true`.

## Options considered
| Развилка | Выбрано | Отклонено и почему |
| --- | --- | --- |
| Канал FE-BE | tRPC | REST + OpenAPI: генерация клиента, больше шагов; GraphQL: избыточен для одного оператора |
| Подключение к Nest | `nestjs-trpc` | свой тонкий адаптер: свой код |
| Откуда `AppRouter` | генератор, файл в git, `contracts:check` | файл не в git, строит turbo: образ frontend тянет backend и бинарь; вручную: дрейф |
| Где схемы клиента | в слайсе backend (QRY-9, QRY-10) | в `packages/contracts`: меняет раскладку QRY; запасной путь, если генератор не справится |
| Как проверить frontend на правку DTO | `inputs` задач + селектор | ребро backend -> frontend в графе: тянет `^build` backend, меняет `turbo prune` и выбор образов |
| Где задать `inputs` | `turbo.json` пакетов с `extends: ["//"]` | ключ `<пакет>#<задача>` в корне: переопределяет задачу целиком, `dependsOn` повторять |
| Выбор на pre-commit | шаг `lefthook.yml` | `futureFlags.affectedUsingTaskInputs`: меняет все `--affected` и `turbo prune`, не проверен |
| `verbatimModuleSyntax` | не выравнивать, в DTO `import type` | править `nest.json`: DI Nest не работает с `import type` |

## Decision
### Канал и адаптеры
1. Канал FE-BE - tRPC на `nestjs-trpc` 2.14.0, путь `/api/trpc` (ADR-027).
2. Роутер tRPC - driving adapter (ADP-1, QRY-9): один `<use-case>.router.ts` на слайс, без бизнес-логики.
3. Входные схемы - Zod, они же request DTO (ADP-3, QRY-10); `output` каждой процедуры - из `*.response.dto.ts` (ADR-014).
4. MCP-сервер для ChatGPT - отдельный driving adapter к тем же командам и запросам (ADP-2).
5. Публичных интеграций на tRPC не строим.

### Тип `AppRouter`
6. `pnpm contracts:generate` (`scripts/contracts-generate.ts`) строит по файлу на backend - `packages/contracts/src/generated/<backend>/server.ts` (`malfbe`, `cpbe`) - через `nestjs-trpc generate --import-extension js`; без роутеров пишет пустой роутер.
7. Файл в git; `pnpm contracts:check` падает, если файл устарел: шаг CI `Contracts are generated`, pre-commit `contracts are generated`.
8. `@bf/contracts` - только типы: `AppRouter`, `RouterInputs`, `RouterOutputs`, клиентские enum (QRY-20); frontend берёт через `import type` только тип своего backend.
9. Сгенерированный файл импортирует из backend только `*.request.dto.ts`, `*.response.dto.ts`, `*.enum.ts` (правило `contracts-only-dtos-from-backend`); что импортирует сам DTO - ADR-014.

### Файлы контракта backend
10. Файлы контракта - `apps/<backend>/src/**/*.{request.dto,response.dto,enum,filter-spec}.ts`; шаблон один - `scripts/lib/backend-contract-files.ts` (R4), его читают `image-check.ts`, `contracts-typecheck.ts`, `.dependency-cruiser.mjs`.
11. `packages/contracts/turbo.json` (`typecheck`, `lint`) и `apps/<frontend>/turbo.json` (`build`, `typecheck`, `lint`): `extends: ["//"]`, `inputs` = `$TURBO_DEFAULT$` + `BACKEND_CONTRACT_TURBO_GLOBS`; `dependsOn` только в корневом `turbo.json`.
12. CI на PR: шаг `Contracts of a DTO-only change` (`pnpm contracts:typecheck`) при правке файла контракта запускает `turbo run typecheck lint --filter=@bf/contracts` и frontend-приложений, без `--force`; на `main` идут все задачи.
13. Pre-commit: шаг `contracts of a DTO change` с той же командой, после eslint, перед `boundaries`.
14. `affectedUsingTaskInputs` не включён: выбор (п. 12, 13) и хеш (п. 11) - два механизма одного факта.
15. DTO пишется под `verbatimModuleSyntax: true`: `import type` и `export type` для типов; backend эту ошибку не покажет.
16. `@bf/query-filter` (`workspace:*`, не сторонняя зависимость по ADR-006) входит в `dependencies` `@bf/contracts` и своего backend с первым DTO на `toZod` (CONTRACT-4).

## Consequences
- Плюс: типы FE-BE без генерации клиента; изменение API видно в диффе `server.ts`.
- Плюс: правка DTO проверяется в contracts и frontend при коммите и на PR; кеш не отдаёт устаревшее зелёное.
- Минус: `@bf/contracts` зависит от исходников backend (ограничено п. 9); нативный бинарь `nestjs-trpc` нужен CI и разработчикам.
- Минус: клиент не на TS получает контракт только через MCP или отдельный адаптер; риск отставания `nestjs-trpc` от Nest.
- Минус: суффиксы повторены в glob `lefthook.yml`, тестом не связаны; DTO прямо в `apps/<backend>/src/` glob не видит.
- Минус: `inputs` видят только файлы с суффиксами; обычный файл, импортированный DTO, в хеш не входит.
- Минус: `test` contracts и frontend на правке только DTO не выбирается; любая правка DTO пересобирает frontend локально.

## Confirmation
- `pnpm contracts:check`: шаг CI `Contracts are generated`, pre-commit `contracts are generated`.
- `pnpm contracts:typecheck:test` (`scripts/contracts-typecheck.test.ts`, шаг CI `Contract typecheck selection`): выбор файлов; оба `turbo.json` совпадают с `BACKEND_CONTRACT_TURBO_GLOBS`, набор задач, `dependsOn` корня.
- `pnpm deps`, `pnpm deps:test`: правило `contracts-only-dtos-from-backend`.
- `.github/workflows/cache-check.yml` (`--force`, ADR-008) ловит файл, пропущенный в `inputs`.
- Ревью: роутер без логики (ADP-1). На настоящем DTO не проверено до CONTRACT-4.

## Revisit when
- `nestjs-trpc` перестаёт поддерживаться, отстаёт от Nest больше чем на мажорную версию или генератор не раскрывает `toZod(S)`: п. 1, 6, запасной путь со схемами в contracts.
- Нужен публичный API или клиент не на TypeScript.
- CONTRACT-4: хеш `@bf/contracts#typecheck` не меняется после правки настоящего DTO или образ frontend не собирается.
- `affectedUsingTaskInputs` проверен на первом модуле: заменяет п. 12-14.
- Новый суффикс DTO; у frontend тесты, зависящие от типов backend; `verbatimModuleSyntax` backend и frontend выровнены.

## Related
- ADR-002, ADR-005, ADR-006, ADR-008, ADR-009, ADR-010, ADR-013, ADR-014, ADR-024, ADR-025, ADR-027.
- Backlog: CONTRACT-4, QUERY-3.
