# ADR index

Architecture Decision Records - технические причины. Тест записи, жизненный цикл и иерархия: стандарт (`docs/standards/vendor/repository-standards-core/docs/tree/docs-decision-records.md`).

Одна запись - одна тема, текст описывает действующее решение; изменение решения - правка записи на месте (ADR-001 п. 8). Записи идут в порядке чтения: каждая опирается только на предыдущие.

| # | Title | Status |
|---|-------|--------|
| [001](ADR-001-repository-standards.md) | Repository Standards и чистый лист | Accepted |
| [002](ADR-002-domain-driven-hexagon.md) | Domain-Driven Hexagon - обязательная архитектура backend | Accepted |
| [003](ADR-003-branching-squash-merge.md) | Ветвление: trunk-based, rebase, squash-merge | Accepted |
| [004](ADR-004-working-language.md) | Рабочий язык | Accepted |
| [005](ADR-005-agent-permissions-and-decisions.md) | Агент: права, границы и порядок решений | Accepted |
| [006](ADR-006-dependency-policy.md) | Зависимости и цепочка поставок | Accepted |
| [007](ADR-007-language-and-runtime.md) | Язык и рантайм | Accepted |
| [008](ADR-008-monorepo-turborepo.md) | Монорепо, модульный монолит, Turborepo | Accepted |
| [009](ADR-009-backend-nestjs.md) | Backend: NestJS | Accepted |
| [010](ADR-010-frontend-nextjs-blueprintjs.md) | Frontend: Next.js и BlueprintJS | Accepted |
| [011](ADR-011-csp.md) | Content-Security-Policy frontend | Accepted |
| [012](ADR-012-api-contract-trpc.md) | Контракт API: tRPC, тип роутера, проверки файлов контракта | Accepted |
| [013](ADR-013-boundaries-kernel-result.md) | Границы архитектуры, shared kernel, Result | Accepted |
| [014](ADR-014-query-filter.md) | Фильтры, поиск, сортировка и пагинация query | Accepted |
| [015](ADR-015-lint-and-testing.md) | Линт, формат и тесты | Accepted |
| [016](ADR-016-logging.md) | Логи | Accepted |
| [017](ADR-017-metrics-and-alerts.md) | Метрики, дашборды и алерты | Accepted |
| [018](ADR-018-datastore-and-db-access.md) | Хранилище: PostgreSQL, Drizzle, подключение, надёжность записи | Accepted |
| [019](ADR-019-migrations.md) | Миграции | Accepted |
| [020](ADR-020-transaction-and-outbox.md) | Транзакция команды и outbox доменных событий | Accepted |
| [021](ADR-021-cdc-debezium.md) | События: CDC через Debezium | Accepted |
| [022](ADR-022-queue-nats.md) | Очередь: NATS JetStream | Accepted |
| [023](ADR-023-platform-digitalocean.md) | Платформа DigitalOcean, тома, бюджет производительности | Accepted |
| [024](ADR-024-pipeline-and-ci.md) | Конвейер: pre-commit, CI, тестовая среда | Accepted |
| [025](ADR-025-container-images.md) | Образы: реестр, сборка, проверки, хранение | Accepted |
| [026](ADR-026-deployment.md) | Деплой: Helm, ArgoCD, тег образа, порядок выката, пробы | Accepted |
| [027](ADR-027-environments-and-ingress.md) | Окружения, адреса, ingress | Accepted |
| [028](ADR-028-secrets.md) | Секреты: Sealed Secrets | Accepted |
| [029](ADR-029-local-environment.md) | Локальная среда: docker compose | Accepted |
| [030](ADR-030-security-baseline.md) | Базовая безопасность | Accepted |
| [031](ADR-031-authentication-authorization.md) | Аутентификация и авторизация | Accepted |
| [032](ADR-032-ai-provider.md) | AI-провайдер | Accepted |
| [033](ADR-033-object-storage.md) | Объектное хранилище | Accepted |
| [034](ADR-034-qr-rendering.md) | Отрисовка QR | Accepted |

Первая ячейка - номер-ссылка на файл; остальное - свободный текст. `scripts/decision-records-check.mjs` сверяет таблицу с файлами. Шаблон: [`_template.md`](_template.md). Решения прототипа не переносятся (ADR-001).

## Группы

| Группа | Записи |
|---|---|
| Как ведётся репозиторий | 001-006 |
| Код: язык, структура, фреймворки, контракт | 007-014 |
| Качество, логи, метрики | 015-017 |
| Данные и события | 018-022 |
| Платформа и доставка | 023-030 |
| Продуктовые сервисы | 031-034 |

## Развилки стандарта (R7) и ответы на них

| Развилка | Ответ |
|---|---|
| Границы доменов и модулей | ADR-002, ADR-013 |
| Ветвление и релизы | ADR-003; откат деплоя - ADR-026 |
| Зависимости и цепочка поставок | ADR-006 |
| Язык, рантайм, фреймворки, инструменты | ADR-007, ADR-009, ADR-010, ADR-015 |
| Логи и наблюдаемость | ADR-016, ADR-017 |
| Топология репозитория и сборка | ADR-008 |
| Стиль API и контракта | ADR-012, ADR-014 |
| Хранилище данных | ADR-018, ADR-019 |
| Модель ошибок | ERR-1..6 (ADR-002); `Result` - ADR-013; отказ со следом - ADR-031 |
| Платформа и описание инфраструктуры | ADR-023 |
| Конвейер проверок и доставки | ADR-024, ADR-025 |
| Деплой | ADR-026, ADR-027 |
| Секреты | ADR-028 |
| События и очередь | ADR-020, ADR-021, ADR-022 |
| Объектное хранилище | ADR-033 |
| AI-провайдер | ADR-032 |
| Аутентификация и авторизация | ADR-031 |
| Стратегия тестирования | ADR-015 |
| Базовая безопасность | ADR-030; агент - ADR-005; CSP - ADR-011 |
| Бюджет производительности и масштабирования | ADR-023 |

## Прежняя нумерация

2026-12-04 владелец велел свести 90 записей в одну на тему и пронумеровать заново (отступление от R7 «Accepted не переписывается, только заменяется»: тема живёт в одной записи, история - в git). Номера ADR в коммитах, PR и тексте до этой даты относятся к прежней серии; ссылки в репозитории переписаны, кроме применённых миграций: их текст неизменяем (ADR-019), номера в них - прежние.

- ADR-001 - прежние 001, 006
- ADR-002 - прежние 002
- ADR-003 - прежние 003
- ADR-004 - прежние 004
- ADR-005 - прежние 056, 059, 063, 087
- ADR-006 - прежние 005, 034, 072
- ADR-007 - прежние 007
- ADR-008 - прежние 008, 009, 073
- ADR-009 - прежние 010
- ADR-010 - прежние 011, 031
- ADR-011 - прежние 055, 066
- ADR-012 - прежние 012, 035, 057, 058, 064, 065
- ADR-013 - прежние 014, 015, 048, 049
- ADR-014 - прежние 024, 050, 051, 067, 068, 069
- ADR-015 - прежние 016, 039, 071
- ADR-016 - прежние 032, 043, 070
- ADR-017 - прежние 083, 084, 085, 086
- ADR-018 - прежние 013, 044, 053, 061
- ADR-019 - прежние 075, 088, 092
- ADR-020 - прежние 025
- ADR-021 - прежние 021, 023, 089, 093
- ADR-022 - прежние 022, 081
- ADR-023 - прежние 017, 052, 090
- ADR-024 - прежние 018, 036
- ADR-025 - прежние 026, 027, 028, 029, 074, 076, 077
- ADR-026 - прежние 019, 030, 046, 047, 080
- ADR-027 - прежние 038
- ADR-028 - прежние 020, 045, 060
- ADR-029 - прежние 033
- ADR-030 - прежние 037, 062, 082
- ADR-031 - прежние 040, 054
- ADR-032 - прежние 041
- ADR-033 - прежние 042
