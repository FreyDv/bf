# ADR-016: Логи

| | |
| --- | --- |
| **Status** | Accepted |
| **Date** | 2026-11-16 |
| **Author** | владелец (стек), агент (остальное) |
| **Decided by** | владелец - pino, Loki и Grafana в кластере (2026-11-11); срок, потолок, сборщик, схема и код - агент по поручению владельца (2026-11-12, 2026-11-16), по отдельности не подтверждены; том вместо Spaces и чтение логов через API - владелец (2026-12-05) |
| **Tags** | stack, observability, logging, cost, boundaries |

## Context
- Код пишет через порт логгера shared kernel (ENF-4), каждая запись несёт correlation id запроса (ENF-5), секретов в логах нет (ERR-6).
- Платформа - Kubernetes на DO (ADR-023); всё ведёт один оператор. Spaces не заведён: первый бакет включает подписку $5 в месяц, том DO 10Gi - около $1 (2026-12-05).
- Loki только хранит и ищет; логи с узлов читает отдельный сборщик. Promtail снят с поддержки с 2026-03-02, замена вендора - Grafana Alloy.
- Объём логов не измерен; общего бюджета облака нет (владелец, 2026-11-13).
- В записи есть id актора, в access-логе ingress был бы IP клиента; персональные данные покупателя - BDR-002.
- nestjs-trpc монтирует роутер в `onModuleInit`, после middleware Nest: middleware nestjs-pino вызовов tRPC не видит.

## Options considered
| Развилка | Выбрано | Отклонено и почему |
| --- | --- | --- |
| Хранение и поиск | Loki и Grafana в кластере, данные Loki на томе DO | только `kubectl logs`: нет хранения и поиска; SaaS: платно, логи у третьей стороны; Managed OpenSearch: дороже и тяжелее; чанки в Spaces: новая подписка $5 в месяц, а логи теряются так же только при удалении тома или аккаунта (владелец, 2026-12-05) |
| Чтение логов Alloy | API Kubernetes: одна Deployment, Role в namespace п. 4 | файлы узла через hostPath: под на каждый узел, доступ к диску узла (владелец, 2026-12-05) |
| Библиотека | pino через nestjs-pino | Nest Logger: нет JSON из коробки; winston: тяжелее и медленнее |
| Срок хранения | 30 дней | 7: инцидент после выходных вне окна; 90: в 2-3 раза больше места при неизвестном объёме |
| Потолок цены | $10 в месяц | $5: первый всплеск ломает срок; $20: непропорционально до первых покупателей |
| Сборщик | Grafana Alloy | Promtail: снят с поддержки; OpenTelemetry Collector: настройка ради будущего (PRG-4) |
| Схема записи | правила здесь, перечень полей в коде | таблица полей в ADR: второй дом факта (R4) |
| Контекст запроса | интерфейс в kernel, AsyncLocalStorage в backend | AsyncLocalStorage в kernel: `node:async_hooks` в kernel |
| Монтирование | `app.use` до всего, что монтирует Nest | `forRoutes` nestjs-pino: не видит tRPC |
| Дом адаптера | пакет каркаса `@bf/logging` (ADR-008 п. 7) | `app.module` или `src/infrastructure/`: нет `<module>/infrastructure/` для STR-6 и правил границ; модуль `src/logging/` в каждом backend: копия каркаса |

## Decision
### Стек и хранение
1. Логгер - pino через nestjs-pino, только в пакете `@bf/logging` (`packages/logging`), который подключают backend-приложения `malbe`, `cpbe` (ADR-008 п. 7); логи - JSON в stdout. `pino-http` - прямая зависимость (peer nestjs-pino).
2. Loki в namespace `monitoring`, single-binary, одна реплика; чанки, индекс, WAL и compactor - на одном томе DO 10Gi класса `do-block-storage-retain`, диск закреплён в `deploy/volumes/` (ADR-023 п. 6-8); Spaces не используется. Без ClusterRole. Поиск - Grafana, источник `Loki` (ADR-017). Значения - `deploy/monitoring/loki-values.yaml`.
3. Сборщик - Grafana Alloy, только для логов (метрики Prometheus тянет сам, ADR-017): одна Deployment читает логи через API Kubernetes с Role только в namespace п. 4, без hostPath (`deploy/monitoring/alloy-values.yaml`).
4. Собираются namespace `bf`, `traefik`, `argocd`; `kube-system` - нет.
5. Access-логи Traefik выключены, пока не скрыты IP клиента и строка запроса: redaction pino защищает только backend.
6. Срок - 30 дней, единственный механизм - compactor Loki с включённым retention.
7. Потолок - $10 в месяц сверх уже оплачиваемого, без новых узлов, балансировщиков и подписок. Превышен - сначала сокращается срок, затем сравнивается цена SaaS. Срок не удлиняют «на всякий случай».
8. Версии Loki, Alloy и их чартов - точные (ADR-006, ADR-026); requests, limits и размер PVC - по замерам, без выдуманных чисел.
9. Решено в OBS-2: чтение - через API (п. 3); лимит приёма 4 МБ/с, всплеск 8 МБ, строка до 256 КБ с обрезкой; уровень в проде - `info` (п. 14), отдельного отсева шума нет; одна реплика Loki и Alloy - перезапуск Alloy может дать дубли или пропуск нескольких секунд.

### Схема записи
10. Метки Loki - только с ограниченным набором значений (namespace, приложение). Correlation id, id актора, код ошибки, путь - поля тела JSON, не метки.
11. Перечень полей - в коде (`LOG_RECORD_FIELDS`, `HTTP_LOG_FIELDS` в `pino-logger.adapter.ts`): `time` (ISO 8601), `level` (имя), `msg`, `correlationId`, `actorId`, `actorSource`, `code` (`MODULE.REASON`, ERR-1), `err`, поля вызывающего; без `pid` и `hostname`.
12. Скрытие: `REDACTED_FIELDS` (`log-redaction.ts`) на верхнем и втором уровне, замена `[redacted]`; глубже - нет, вызывающий не логирует объекты целиком. Значения параметров подписи ссылок Spaces (`X-Amz-Signature`, `X-Amz-Credential`, `X-Amz-Security-Token`) маскируются в каждой строке.
13. Access-запись - белый список: `req = { method, path }` без строки запроса (tRPC кладёт туда ввод), `res = { statusCode }`, `responseTime`; без заголовков и адреса клиента. Проба `/api/health` не пишется (ADR-026).
14. Уровень - `LOG_LEVEL`, по умолчанию `info`, уровни pino; неверное значение останавливает запуск (ERR-3). В тестах backend - `silent`.

### Код
15. `@bf/kernel` (`packages/kernel`): `Logger`, `LogFields`, `ErrorCode`, `JsonValue`, `RequestContext` и `Result` (ADR-013); `InMemoryLogger` (TST-5) - отдельным путём `@bf/kernel/testing`. Остальное из ENF-4 добавляет первый потребитель (PRG-3).
16. Порт: `debug`, `info`, `warn`, `error(message, fields?)`, без `child()`. `correlationId`, `actorId`, `actorSource` вызывающий не передаёт: тип `never`, адаптер вырезает их в рантайме и берёт из контекста.
17. Контекст запроса: в kernel - интерфейс только для чтения; реализация `AsyncLocalRequestContext` в `@bf/logging`, объект на каждый запрос (ENF-5). Вне запроса `correlationId: null`; потребитель NATS или воркер открывает свой `run()` с id сообщения; запись без контекста - только старт и остановка. `actorId`, `actorSource` - null до AUTH-3.
18. Входящий `x-request-id` принимается, только если это UUID (36 символов), иначе `crypto.randomUUID()`; id возвращается в заголовке `x-request-id`.
19. `configureApp` (`@bf/nest-bootstrap`) первым вызывает `configureLogging` (`@bf/logging`): middleware контекста, pino-http, `app.useLogger` (nestjs-pino с `useExisting: true`) - до `onModuleInit` nestjs-trpc. `bootstrap` - `bufferLogs: true`; nestjs-trpc пишет через `Logger` Nest, то есть JSON.
20. Пакет `@bf/logging` технический: `src/infrastructure/`, `src/logging.module.ts` (`@Global`), `src/logging.tokens.ts` (символы `LOGGER`, `REQUEST_CONTEXT`); модули backend берут `LoggingModule`, токены и `configureLogging` только из входа пакета. Отступление от STR-1, STR-9, PRG-1 - только для него и `@bf/health` (ADR-026); остальные правила действуют; третий такой модуль - новая запись.
21. `pino`, `nestjs-pino`, `pino-http` импортируют только `<модуль>/infrastructure/` и `<модуль>/<модуль>.module.ts`, в backend и в `packages/logging/src/` (правило `dep-4-pino-only-in-infrastructure-and-module-wiring`, ENF-1). `neverthrow` - только в `packages/kernel`.
22. У kernel нет своих конфигов инструментов: lint - `--config ../config/eslint/package-root.js`, vitest - по умолчаниям; правила границ kernel не ослабляются.

## Consequences
- Плюс: каждая запись backend несёт `correlationId` и актора без участия вызывающего; секреты по списку и ввод tRPC в лог не попадают.
- Плюс: поиск по логам без платного сервиса; pino виден только пакету `@bf/logging`.
- Минус: потолок $10 - намерение, не расчёт.
- Минус: все логи на одном томе: удаление тома или кластера с `--dangerous` теряет их, как метрики Prometheus (ADR-017); один Alloy - единая точка отказа сбора.
- Минус: скрытие только на двух уровнях вложенности.
- Минус: пакет `@bf/logging` - исключение из STR-1, STR-9, PRG-1.

## Confirmation
- `pnpm deps` и `pnpm deps:test` (`scripts/boundaries.test.ts`, фикстуры п. 21), шаг `Architecture boundaries` в CI.
- `packages/kernel/src/result.test.ts`, `packages/kernel/src/testing/in-memory-logger.test.ts`.
- `packages/logging/src/infrastructure/*.test.ts`: `correlationId` после `await`, скрытие на двух уровнях и подписи ссылок, перечень полей, `LOG_LEVEL`, UUID из заголовка, вызов `/api/trpc` в контексте и без строки запроса, строки nestjs-trpc - JSON.
- `pnpm charts:test`: access-логи Traefik выключены; Loki - 30 дней на томе Retain 10Gi, без ClusterRole; Alloy - Role только в `bf`, `traefik`, `argocd`, метки `namespace`, `app`, `container`.
- Ревью `pre-pr-review` на PR OBS-2: пп. 2-9; владелец раз в месяц сверяет счёт DO с п. 7.

## Revisit when
- Расход Loki вышел за $10 в месяц и сокращение срока не помогло.
- Потеря логов при потере тома помешала разбору инцидента, или логи за 30 дней подходят к 10Gi тома.
- Нужны логи `kube-system` или access-логи Traefik.
- Появилась точка входа не HTTP (потребитель NATS, воркер): п. 17.
- Нужны скрытие глубже второго уровня или `child()` в порту.
- Нужен трейсинг: id трассы рядом с correlation id или вместо него.
- Alloy снят с поддержки, как Promtail.
- Правовой режим данных покупателя (BDR-002) требует срока или удаления, несовместимых с 30 днями.

## Related
- ADR-006, ADR-013, ADR-015, ADR-017, ADR-023, ADR-026, ADR-028, ADR-030, ADR-031, ADR-033; BDR-002.
- Backlog: OBS-2, AUTH-3.
- Runbooks: `docs/runbooks/malinina-kubernetes.md`.
