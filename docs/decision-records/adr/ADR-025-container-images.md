# ADR-025: Образы: реестр, сборка, проверки, хранение

| | |
| --- | --- |
| **Status** | Accepted |
| **Date** | 2026-11-16 |
| **Author** | владелец; агент (хранение, обновление digest, пиры `@trpc/server`) |
| **Decided by** | владелец (реестр, устройство, сборка, проверки, 2026-11-10..12); агент по поручению владельца (хранение, digest, пиры, 2026-11-16) |
| **Tags** | ci, docker, images, registry, supply-chain |

## Context
- Репозиторий публичный; кластер тянет образ по тегу из `deploy/apps/<app>/image.yaml` (ADR-026). Новый платный ресурс требует ADR.
- Секрет в слое публичного образа читает любой, удалением образа его не отозвать.
- Владелец один: блокировка на каждой свежей CVE базового образа останавливает всю работу.
- Откат - revert коммита тега: образ прежнего SHA должен оставаться в реестре.
- Опубликованный тег - индекс OCI: платформенный образ и аттестация (SBOM, provenance) - отдельные версии пакета без тегов.
- `@trpc/server` объявляет пиры `next` и `typescript`; pnpm разрешал их из workspace, и `pnpm deploy --prod` клал около 210 МБ `next` в образ backend.

## Options considered
| Развилка | Выбрано | Отклонено и почему |
| --- | --- | --- |
| Реестр | GHCR, публичные пакеты | DO Container Registry: платный сверх малого тарифа, токен DO в CI |
| База | `node:<версия>-slim` (Debian, glibc) | alpine: musl ломает нативные модули; distroless: нет shell, тяжёлая отладка |
| Сборка из монорепо | `turbo prune --docker` и multi-stage | весь репозиторий в контексте: любая правка сбрасывает кэш; `dist` вне Docker: окружения расходятся |
| Кэш сборки | `type=gha` | `type=registry`: лишние пакеты, их чистить |
| Уязвимости | Trivy сообщает, не блокирует | блокирующий Trivy: свежая CVE Debian останавливает единственного разработчика |
| Поставка hadolint и Trivy | Docker-образы по digest | бинарь с sha256: свой скрипт на инструмент; action: чужой код |
| Хранение | 20 тегов истории `image.yaml` и 30 дней, свой скрипт | 10 тегов: около суток отката; `actions/delete-package-versions`: зависимость, не знает истории `image.yaml` |
| Обновление digest | свой `scripts/image-pins.ts` и недельная проверка | Renovate: приложение GitHub и новый инструмент; Dependabot: ADR-030, пины `image-check.ts` не видит |
| Лишние пиры `@trpc/server` | `overrides` со значением `"-"` | `dedupePeerDependents: false`: граф не изменился; удалять файлы после `deploy`: ломает `.pnpm` |

## Decision
### Реестр
1. Образы - `ghcr.io/freydv/bf-<app>` (`bf-malfe`, `bf-malfbe`, `bf-cpfe`, `bf-cpbe`); пакеты публичные, видимость проверяется, а не предполагается.
2. Тег - SHA коммита; `latest` не публикуется.
3. Кластер тянет образы анонимно, `imagePullSecret` нет.
4. Право `packages: write` - у job `publish` (`GITHUB_TOKEN`) и у job `ghcr-retention.yml` (п. 22), больше ни у кого.
5. В образ не попадают секреты и `.env` (`.dockerignore` в корне; секреты - ADR-028).

### Устройство образа
6. `apps/<app>/Dockerfile`, контекст - корень монорепо; вспомогательные скрипты сборки - TypeScript через `node`, не bash (ADR-007).
7. База - `node:<версия .nvmrc>-slim@sha256:...` во всех `FROM` (сейчас `26.13.0`), один digest на все.
8. Стадии: `base` (pnpm по хешу `packageManager`, ADR-006; turbo версии из `package.json`) -> `prune` (`turbo prune <app> --docker`) -> `build` (`pnpm install --frozen-lockfile`, `build`) -> `runtime`.
9. `runtime` без dev-инструментов и `pnpm`: backend - `pnpm deploy --prod`, `dist`, `scripts/` и `migrations/` для Job миграций (ADR-019); frontend - вывод `output: standalone` (ADR-010).
10. Пользователь `node`; корневую ФС только для чтения ставит чарт (ADR-026).
11. Запуск `node <entry>`, не `pnpm start`: SIGTERM доходит до процесса. `HEALTHCHECK` нет: пробы в чарте (ADR-026).
12. Backend - один образ на все точки входа (ADR-008); процесс выбирает команда в Helm-значениях.
13. Связь, которую `turbo prune` не видит в `package.json`, добавляется в `prune` явно: frontend - вместе со своим backend, `turbo prune @bf/malfe @bf/malfbe`, `turbo prune @bf/cpfe @bf/cpbe` (тип роутера, ADR-012).
14. `overrides` `'@trpc/server>next': '-'` и `'@trpc/server>typescript': '-'` в `pnpm-workspace.yaml`: этих пиров нет в графе и в образе backend; это не новая зависимость (ADR-006).

### Сборка и проверки в CI
15. Сборка - `docker/build-push-action` на BuildKit, кэш `type=gha` по приложению, только `linux/amd64`.
16. Job `image` (PR и `main`) - один job без matrix, группа шагов на приложение. Набор - `node scripts/image-check.ts affected`: на PR затронутые (`turbo ls --affected`), на `main` все; правка `.dockerignore`, `scripts/image-check.ts` или `ci.yml` затрагивает все, правка контрактных файлов backend - и frontend своего продукта.
17. hadolint по каждому Dockerfile; ошибка (`--failure-threshold error`) блокирует.
18. Trivy по слоям на секреты: находка или не запустившийся сканер блокирует. Trivy по уязвимостям: HIGH и CRITICAL с исправлением - в summary job, не блокирует; недельного прогона нет.
19. hadolint и Trivy - Docker-образы по digest из `scripts/image-check.ts` (сейчас hadolint 2.15.1, Trivy 0.76.1).
20. `publish` (только push в `main`, `needs: [ci, image]`): сборка с `load` из кэша `image` -> скан секретов -> push из того же кэша с SBOM, provenance (`mode=max`) и метками OCI (`docker/metadata-action`) -> `docker pull` без авторизации.

### Хранение и обновление
21. Пакет `bf-<app>` хранит: тег `image.yaml` на `main`; последние 20 разных тегов истории `image.yaml`; всё моложе 30 дней; любой тег не-SHA; манифесты оставленного индекса. Остальное удаляется; нет тега `image.yaml` в реестре - не удаляется ничего, прогон падает.
22. `.github/workflows/ghcr-retention.yml` (`scripts/ghcr-retention.ts`): по воскресеньям 06:00 UTC удаляет; ручной запуск печатает план, удаляет при `apply: true`.
23. `pnpm image:pins check` (шаг `Image pins` в `ci`, без сети): тег `node` равен `.nvmrc`, один digest на все `FROM node`; один образ (репозиторий и тег) держит один digest во всех файлах: `apps/*/Dockerfile`, `scripts/image-check.ts`, `compose.yaml`, `deploy/debezium/values.yaml`, `deploy/nats-streams/values.yaml` (формат `repo:tag@digest` и блок `image` с `repository`/`tag`/`digest`); расхождение называет файлы.
24. `pnpm image:pins bump` пишет digest того же тега из Docker Hub или quay.io (анонимно, `quay.io/...` - quay), в оба формата, только если образ собран не меньше 7 дней назад (ADR-006); смена самого тега - ручная правка в PR, digest заполняет `bump`.
25. `.github/workflows/image-pins.yml`: по понедельникам `bump --dry-run`; упавший прогон - письмо владельцу «пора», PR с `bump` делает агент (ADR-005).

## Consequences
- Плюс: нет платного реестра и токена реестра; секрет в слое не уходит в публичный образ.
- Плюс: правка кода не пересобирает слой зависимостей; плохой Dockerfile ловится на PR.
- Плюс: откат ревертом достаёт до 20 выкаток назад и не меньше 30 дней.
- Минус: скомпилированный код и версии зависимостей публичны; приватный по ошибке пакет ломает выкатку.
- Минус: образ с известной уязвимостью доходит до прода; её видит только тот, кто читает summary.
- Минус: сканируются слои из того же кэша, а не побайтово ушедший образ.
- Минус: удалённую версию не вернуть; новые версии hadolint и Trivy не ищутся, освежается только digest.
- Минус: GitHub - единая точка отказа для сборки и образов.

## Confirmation
- `ci.yml`: шаги `image`; в `publish` шаг `Pull the images anonymously` падает и называет каждый не публичный пакет.
- `pnpm image:pins check`, `pnpm image:pins:test`, `pnpm ghcr:retention:test` (шаги `ci`).
- Ревью: в Dockerfile нет `COPY .env` и секретов в `ARG`; новое приложение - та же схема стадий и своя группа шагов в `image` и `publish`.

## Revisit when
- Репозиторий становится приватным, или GitHub берёт деньги за хранение публичных пакетов.
- Нативная зависимость не собирается на glibc, нужна отладка без shell, Node выходит из LTS (ADR-007).
- Кэш `gha` вытесняется регулярно (тогда `type=registry`) или узлам нужен arm64.
- Второй разработчик: Trivy блокирует по уязвимостям, недельный прогон.
- Откат нужен дальше 20 выкаток или 30 дней; появились теги не-SHA (подписи).
- Подключён бот обновлений; пин по digest появился в файле вне `pinFiles` (новый чарт или values) или в реестре кроме Docker Hub и quay.io.
- Backend использует адаптер `next` из `@trpc/server`, или пакет перестал объявлять эти пиры.

## Related
- ADR-005, ADR-006, ADR-007, ADR-008, ADR-010, ADR-012, ADR-019, ADR-024, ADR-026, ADR-028, ADR-030.
- Runbooks `docs/runbooks/github-settings.md`, `docs/runbooks/argocd.md` (откат).
