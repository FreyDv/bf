# ADR-024: Конвейер: pre-commit, CI, тестовая среда

| | |
| --- | --- |
| **Status** | Accepted |
| **Date** | 2026-11-12 |
| **Author** | владелец; агент (раскладка jobs) |
| **Decided by** | владелец (единый конвейер 2026-11-06; раскладка jobs одобрена 2026-11-12) |
| **Tags** | ci, hooks, pipeline, testing |

## Context
- Несколько приложений в монорепо (ADR-008); владелец хочет одни шаги локально, в PR и на `main`.
- В удалённую БД пишет только человек или механизм деплоя (красный флаг 1).
- `compose.yaml` (ADR-029) уже держит версии и флаги Postgres и NATS и тестовые базы `mal_test`, `cp_test` (TST-3).
- Право записи пакетов нужно только публикации образов (ADR-025).

## Options considered
| Развилка | Выбрано | Отклонено и почему |
| --- | --- | --- |
| Где проверять миграции | чистый Postgres в контейнере CI | боевая БД в PR: красный флаг 1, блокировки, боевые учётные данные; клон прода: платный кластер, токен DO в CI |
| Среда e2e | `pnpm local:up` из `compose.yaml` | `services:` в workflow: версии в двух местах |
| Раскладка jobs | jobs с разными правами в одном `ci.yml` | один job: `packages: write` на всё; отдельные workflow: дубли setup |

## Decision
### Контракт приложения
1. Имена скриптов: `typecheck`, `lint`, `test`, `test:e2e`, `build`; недостающие Turborepo пропускает (ADR-008).
2. Prettier (`pnpm format:check`) и границы (`pnpm deps`, ADR-013) - корневые задачи вне Turborepo.
3. От приложения нужны только Dockerfile (ADR-025) и Helm-значения (ADR-026); своего конвейера нет.

### Pre-commit
4. `lefthook.yml`, `piped: true`, по staged-файлам и затронутым пакетам: `tsc` -> `prettier --write` -> `eslint --fix` -> границы; шаги контрактов (ADR-012), чартов (ADR-026) и запечатывания (ADR-028) - на своих местах.
5. Исправленные файлы возвращаются в индекс; хук ставит `pnpm install` (postinstall lefthook в `allowBuilds`).
6. Хук обходим (`--no-verify`), гарантия - CI; агентам обход запрещён.

### CI
7. `.github/workflows/ci.yml`: триггеры `push` в `main` и `pull_request`, без `pull_request_target`; сверху `permissions: contents: read`.
8. Jobs: `ci`, `image` и `publish` (ADR-025), `tag` (ADR-026). Обязательные проверки `main`: `ci`, `image`, `spec-guard`, `secret scan`.
9. Порядок `ci`: контракты -> `tsc` -> `prettier` -> `eslint` -> границы -> тесты скриптов -> unit -> e2e -> доставка CDC (ADR-021) -> миграции -> чарт.
10. PR проверяет затронутое (`--affected`), push в `main` - всё.
11. Боевых учётных данных БД в CI нет.
12. Каждый `uses:` закреплён 40-символьным SHA.
13. Отмена идущего run - только у PR; run на `main` не отменяется.

### Тестовая среда
14. e2e: `pnpm local:up` (без профиля `cdc`, `--wait`), базы `mal_test`, `cp_test`; шаг идёт, только если `turbo run test:e2e --dry=json` видит задачу с командой.
15. `test:e2e` в `turbo.json`: без кэша, `dependsOn: ^build`, `passThroughEnv` - `DB_*` (ADR-018) и `NATS_URL`; запуск `--concurrency=1`.
16. Значения CI локальные: `127.0.0.1`, `5432`, `mal_test` (у `cpbe` - `cp_test`), `app`, `disable`, `doadmin`, `bf_local_only` (ADR-029).

### Миграции в CI
17. `pnpm migrations:check` - только на PR и только если PR трогал миграции, модели хранения, `drizzle.config.ts` или `database/schema/`; что проверяется - ADR-019.
18. База проверки - одноразовый контейнер с образом Postgres из `compose.yaml`.

## Consequences
- Плюс: одни правила для всех приложений; PR не получает ни доступа к проду, ни блокировок на нём.
- Плюс: версии БД и NATS одни для локальной среды и CI.
- Минус: пустая БД не ловит проблем реальных данных (долгие блокировки, уникальность).
- Минус: `--fix` в хуке меняет файлы автоматически.

## Confirmation
- `lefthook.yml`, `.github/workflows/ci.yml`; ruleset `main` - `docs/runbooks/github-settings.md`.
- `pnpm migrations:test` (шаг `Migration check works`) проверяет сам скрипт против настоящего Postgres.
- Ревью: SHA у каждого `uses:`, те же имена скриптов у нового приложения.

## Revisit when
- Миграция, прошедшая проверку, ломает прод (тогда клон прода из бэкапа).
- Время CI на PR превышает приемлемое владельцу.
- Появляется второй разработчик и хук мешает.

## Related
- ADR-008, ADR-012, ADR-013, ADR-018, ADR-019, ADR-021, ADR-025, ADR-026, ADR-028, ADR-029.
- `docs/runbooks/github-settings.md`; AGENTS.md красный флаг 1.
