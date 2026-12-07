# ADR-008: Монорепо, модульный монолит, Turborepo

| | |
| --- | --- |
| **Status** | Accepted |
| **Date** | 2026-11-16 |
| **Author** | владелец; агент |
| **Decided by** | владелец (топология, Turborepo; два продукта, имена приложений и каркас в пакетах - 2026-12-04; пакеты каркаса backend по одному на тему - 2026-12-05; пакеты каркаса frontend по одному на тему - 2026-12-06; фреймворк в пакетах каркаса - обычной зависимостью, не peer - 2026-12-06; `withCsp` для своего шага приложения в `proxy.ts` - 2026-12-06; пакеты `@bf/database` и `@bf/command-bus`, своя шина без `@nestjs/cqrs` - 2026-12-06); агент по поручению владельца (еженедельный прогон с `--force`) |
| **Tags** | stack, topology, monorepo, build, ci |

## Context
- Один владелец, одна команда, общий релизный цикл; нужны кроны и воркеры, но не отдельные сервисы.
- ADR-002 требует модулей по домену и общения только через фасады и сообщения (DEP-5).
- `ci` восстанавливает кэш Turborepo прошлых прогонов: задача с пропущенным файлом в `inputs` тихо проходит на устаревшем попадании.
- Владелец, 2026-12-04: два продукта - пирожные на `malinina.ca` и checkpoints на `cp.malinina.ca`; у каждого свои frontend и backend; в backend-приложениях только бизнес, каркас переиспользуется.

## Options considered
| Развилка | Выбрано | Отклонено и почему |
| --- | --- | --- |
| Топология | монорепо, модульный монолит | несколько сервисов: инфраструктура без второй команды; полирепо: нет общего релиза |
| Запуск задач | Turborepo | только pnpm: нет кэша, порядок руками; Nx: тяжелее, стандарт - от 10+ пакетов, границы уже у dependency-cruiser |
| Два продукта | по паре приложений на продукт (`malfe`/`malbe`, `cpfe`/`cpbe`) | один backend на оба: модули продуктов в одном процессе и одном релизе, общий отказ |
| Каркас приложений | в пакетах; в `apps/*be` только бизнес-модули (domain, use case'ы, их адаптеры) | каркас копией в каждом приложении: правка безопасности и логов дважды; use case'ы в пакетах: против STR-2, STR-6, DEP-5 (ADR-002) |
| Нарезка каркаса | маленькие пакеты, по одному на тему, отдельно для backend и frontend | один пакет каркаса: раннер миграций тянул бы NestJS, правка логов пересобирала бы всё; один пакет на frontend: правка CSP пересобирала бы и `next.config`, и проверку здоровья |
| Удалённый кэш | нет | внешний сервис (красный флаг 3) |
| Проверка кэша | отдельный workflow раз в неделю с `--force` | `schedule` в `ci.yml`: запускает `image`, `publish`, `tag`; `--force` на каждом push в `main`: каждый merge дольше |

## Decision
### Топология
1. Один pnpm-монорепозиторий: `apps/*`, `packages/*`.
2. Каждый backend - модульный монолит, модули по ADR-002 (STR-1..9) внутри `apps/<app>/src`; их границы держит dependency-cruiser (ADR-013), не граф Turborepo.
3. Из одной кодовой базы - несколько точек входа (HTTP API, воркеры-консьюмеры очереди, кроны): отдельные процессы, не отдельные сервисы; общий код и релиз.
4. Модуль выделяется в сервис только по сигналу из «Revisit when».
5. Приложения не импортируют друг друга; общий код - только через пакеты.
6. Два продукта, у каждого пара приложений: `malfe` (frontend `malinina.ca`), `malbe` (backend `malinina.ca/api`), `cpfe` (frontend `cp.malinina.ca`), `cpbe` (backend `cp.malinina.ca/api`); адреса - ADR-027, базы - ADR-018.
7. В `apps/malbe` и `apps/cpbe` - только бизнес-модули (domain, application - use case'ы, их infrastructure и адаптеры, ADR-002) и точка входа, собирающая их с каркасом. Каркас - в пакетах `packages/*`, по одному на тему: `@bf/nest-bootstrap` (запуск NestJS, `configureApp`, `ShellModule`: логирование, health, база, шина команд и tRPC под `/api/trpc`), `@bf/logging` (ADR-016), `@bf/health` (ADR-026), `@bf/database` (пул своей базы, транзакция команды и outbox, ADR-018, ADR-020), `@bf/command-bus` (своя шина команд и запросов с middleware, токены портов транзакции, часы и id; ADR-020), `@bf/migrate` (раннер, миграции платформы, экспорт схемы; без NestJS и других пакетов каркаса, ADR-019). `main.ts` приложения вызывает `bootstrap(AppModule)`, `AppModule` импортирует `ShellModule` и бизнес-модули. Следом - пакеты NATS, метрик и tRPC.
8. Так же frontend: в `apps/malfe` и `apps/cpfe` - свои страницы и фичи; каркас - в пакетах, по одному на тему: `@bf/next-csp` (proxy с nonce, обёртка `withCsp` для своего шага приложения перед ним и корневой документ `RootDocument` с `connection()`, ADR-011), `@bf/next-health` (обработчик `/healthz`, ADR-026), `@bf/next-config` (базовый `next.config`: `output: 'standalone'`). В приложении остаются тонкие файлы, которые Next ищет на месте: `proxy.ts` (реэкспорт `proxy` или одна строка `export const proxy = withCsp(<шаг приложения>)`, и литерал `config` с `matcher`), `app/layout.tsx` (реэкспорт `RootDocument`), `app/healthz/route.ts` (реэкспорт `GET` и литерал `dynamic`), `next.config.ts` (`baseConfig`). `config` и `dynamic` - литералы в приложении: Next читает их из файла без запуска, и `next build` отказывает реэкспорту («It mustn't be reexported»). Клиент tRPC, тема Blueprint и общие компоненты - следующими пакетами, когда появятся.
9. Каркас backend и frontend вынесен в пакеты (SHELL-1 закрыт). Пакет каркаса держит фреймворк (`next`, `react`, `react-dom`, `@nestjs/*`, `nestjs-trpc`, `@trpc/server`, `reflect-metadata`, `rxjs`, `zod`) обычной зависимостью с той же точной версией, что и приложения; версию меняют во всех `package.json` сразу - тогда pnpm держит одну копию. `peerDependencies` не защищают: пакет workspace берёт фреймворк из своих зависимостей, а расхождение версий `pnpm install` пропускает даже со `strictPeerDependencies` (проверено 2026-12-06).

### Пакеты
10. Пакет - приложение или общий код, не доменный модуль: `apps/malbe`, `apps/cpbe` (ADR-009), `apps/malfe`, `apps/cpfe` (ADR-010), `@bf/contracts` (ADR-012), `@bf/kernel` (ADR-013), `@bf/query-filter` (ADR-014), `@bf/test-db` (ADR-015), `@bf/db-utils` (ADR-018), пакеты каркаса из п. 7 и 8, `@bf/config`.
11. `@bf/config` - единственный дом конфигураций: профили `tsconfig` (`base`, `node-lib`, `nest`, `next`, `next-lib` - пакеты каркаса frontend, собираемые `tsc` с JSX; строгие флаги ADR-007 только здесь), фабрики ESLint (`base`, `nest`, `next`), Prettier, базовый Vitest с SWC.
12. `@bf/config` не собирается (JSON и ESM-файлы); потребители подключают его как `workspace:*`.

### Turborepo
13. Задачи запускает Turborepo поверх pnpm workspaces; версия закреплена точно (ADR-006).
14. Граф задач - один корневой `turbo.json`; `turbo.json` пакетов задают только `inputs` (ADR-012).
15. `build`, `typecheck`, `lint`, `test` зависят от `^build` и кэшируются; `outputs` сборки - `dist/**`, `.next/**` без `.next/cache/**`. `test:e2e` (против БД), `dev`, `secrets:seal` не кэшируются; миграции и деплой - вне графа.
16. `envMode: strict`: переменные, влияющие на результат, объявляются в `env`/`globalEnv`, секреты - только `passThroughEnv`, в хеш и логи не попадают; `globalDependencies` - lockfile, `pnpm-workspace.yaml`, `.nvmrc`.
17. Кэш - локальный `.turbo/cache` и его копия в CI (`actions/cache`); удалённого кэша нет.
18. Проверка границ, `self-verify` и гарды стандарта - отдельные шаги из корня, вне графа: нарушение не прячется за кэшем.
19. `.github/workflows/cache-check.yml`: по понедельникам 06:00 UTC и вручную, `contents: read`, без восстановления кэша - `pnpm contracts:check` и `pnpm turbo run typecheck lint test --force`; не обязательная проверка, о падении GitHub пишет владельцу.
20. Падение `cache-check` при зелёном `ci` - ошибка кэша: чинится добавлением файла в `inputs`, а не отключением прогона.

## Consequences
- Плюс: один деплой и набор версий; порядок задач декларативен, повторный прогон почти мгновенный; конфиги в одном месте.
- Минус: процессы одной кодовой базы масштабируются вместе; правка общего конфига сбрасывает кэш всех пакетов.
- Минус: четыре образа и четыре Application вместо двух; правка пакета каркаса пересобирает все приложения.
- Минус: неверные `inputs` дают устаревший кэш до недели; e2e и образы `cache-check` не покрывает.
- Минус: версия фреймворка, изменённая в приложении и забытая в пакете каркаса, даёт вторую копию фреймворка; автоматической проверки нет (п. 9).

## Confirmation
- `pnpm deps`: правило `apps-do-not-import-each-other` и правила слоёв (ADR-013); каркас backend - `shell-packages-no-apps`, `shell-packages-only-through-entry-points`, `migrate-plain-node`, `domain-no-shell-packages`; каркас frontend - `next-shell-packages-no-apps`, `next-shell-packages-only-through-entry-points`, `next-shell-no-nest`; каркасы врозь - `frontends-no-nest-shell`, `backends-no-next-shell`.
- Шаги `turbo run` в `.github/workflows/ci.yml`; `cache-check.yml` раз в неделю; ревью `inputs`/`outputs` при добавлении пакета.

## Revisit when
- Вторая команда со своим циклом релизов, или модулю нужно независимое масштабирование, которого не даёт отдельная точка входа.
- Пакетов 10 и больше и нужны границы на уровне оболочки (тогда Nx).
- Время CI неприемлемо владельцу и удалённый кэш окупается (тогда `cache-check` нужен и против него).
- `cache-check` дважды нашёл ошибку кэша: чаще, или `--force` на `main`.
- Turborepo меняет лицензию или условия.
- В пакетах каркаса оказались две копии фреймворка (п. 9): тогда проверка единой версии в CI.
- Продуктам нужен общий модуль (одни данные или вход): тогда общий модуль-пакет или сообщения, решается отдельно.

## Related
- ADR-002, ADR-006, ADR-007, ADR-009, ADR-010, ADR-012, ADR-013, ADR-024; Node-стандарт: `docs/standards/vendor/repository-standards-node/DECISIONS.md`, пункт 2.
