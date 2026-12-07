# Архитектура

> Как система **построена**: структура и границы. Поведение - в [спеках](../specs/), причины - в [ADR](decision-records/adr/README.md). Изменение компонента или границы меняет этот файл в том же PR.

## Overview

Два продукта в одном pnpm-монорепо (ADR-008): пирожные (`malfe`, `malbe`) и checkpoints (`cpfe`, `cpbe`); каждый backend - модульный монолит на NestJS, каждый frontend - Next.js; backend по Domain-Driven Hexagon ([`architecture-rules.md`](../.claude/rules/architecture-rules.md), ADR-002). Работает в Kubernetes DigitalOcean (кластер `malinina`, ADR-023). Бизнес-модулей пока нет: каждый backend - точка входа и `AppModule` с каркасом из пакетов `@bf/nest-bootstrap` (логирование `@bf/logging`, проба `@bf/health`, база и outbox `@bf/database`, шина команд `@bf/command-bus`, tRPC) и `@bf/migrate` (раннер и миграции платформы: outbox `deo`, heartbeat CDC, слот, публикация) (ADR-008 п. 7, ADR-019); каждый frontend - страница и тонкие файлы, которые Next ищет на месте, с каркасом из пакетов `@bf/next-csp` (CSP с nonce и корневой документ), `@bf/next-health` (`/healthz`), `@bf/next-config` (базовый `next.config`) (ADR-008 п. 8).

## Diagrams - the C4 model

- **Context (уровень 1):** [персоны](personas.md), ChatGPT через MCP (BDR-001), OpenAI (ADR-032), DO Spaces (ADR-033) - диаграмма с первой спекой.
- **Container (уровень 2):** таблица в Components.
- **Component (уровень 3):** модули backend по STR-6: срезы `commands/`, `queries/`, слои `domain`, `application`, `infrastructure`, driving adapters.
- **Code (уровень 4):** не рисуется; истина - код и спеки.

## Components

| Контейнер | Что делает | Решение |
|---|---|---|
| `malfe`, `cpfe` | Next.js, `/` на `malinina.ca` и `cp.malinina.ca`; данные со своего backend через tRPC и `@bf/contracts`; CSP, `/healthz` и базовый конфиг - пакеты каркаса frontend | ADR-008, ADR-010, ADR-011, ADR-012 |
| `malbe`, `cpbe` | NestJS, `/api` своего хоста; tRPC на `/api/trpc`; Job миграций перед выкатом | ADR-009, ADR-012, ADR-019 |
| `bfdb` | DO Managed PostgreSQL 18, базы `mal` (`malbe`) и `cp` (`cpbe`), в каждой схема `app`, один логин `doadmin` | ADR-018 |
| Debezium Server | релиз на базу (`debezium-mal`, `debezium-cp`): WAL -> NATS, outbox `app.deo` в стрим `MAL` / `CP`, изменения таблиц в `MAL_CDC` / `CP_CDC` | ADR-020, ADR-021 |
| NATS JetStream | события и задачи воркеров, `nats://nats.bf.svc:4222` | ADR-022 |
| Traefik | ingress за балансировщиком DO (TLS на балансировщике), заголовки, лимиты | ADR-027 |
| Мониторинг | Prometheus, Grafana (`log.malinina.ca`, алерты в Telegram), blackbox, `postgres_exporter`; логи - Loki на томе и Alloy, поиск в Grafana | ADR-016, ADR-017 |

## Boundaries and invariants

- Зависимости внутрь, домен без фреймворков и ввода-вывода, модули общаются через `public/`, порты или сообщения (ADR-002). Проверка - `pnpm deps` и шаг CI `Architecture boundaries` (ENF-1, ADR-013).
- Общий код - только пакеты `packages/*`, приложения друг друга не импортируют (ADR-008 п. 5); shared kernel - `@bf/kernel` (ADR-013).
- Продукты не делят ни базу, ни стримы: backend читает и пишет только свою базу (ADR-018 п. 4).
- Фильтры query - QRY (ADR-014).
- Команда - одна транзакция; события пишутся в outbox в ней же (ADR-020).

## Data

- Postgres `bfdb` - единственное хранилище состояния, база на продукт; Drizzle, persistence-модель отдельно от домена (ADR-018); миграции только вперёд (ADR-019); DDL - `database/schema/`.
- Медиа - приватные бакеты DO Spaces (ADR-033).
- Тома кластера (NATS, Prometheus, Grafana) - `deploy/volumes/` (ADR-023).

## Integrations

- ChatGPT через MCP - отдельный driving adapter к тем же командам и запросам (ADR-012 п. 4); пока не построен.
- OpenAI - через порт модуля (ADR-032); пока не используется.

## Runtime and deploy

- Одно окружение `production`: namespace `bf`, хост на продукт - `malinina.ca`, `cp.malinina.ca` - за одним балансировщиком и сертификатом (ADR-027).
- GitOps: ArgoCD из `deploy/argocd/`, общий чарт `deploy/charts/app`, значения в `deploy/apps/<app>/` (ADR-026); тег образа коммитит бот после CI (ADR-025, ADR-026).
- Секреты - Sealed Secrets (ADR-028). Облачный слой - [runbooks](runbooks/).
- Локально - `compose.yaml` (ADR-029).

## Key decisions

Индекс и группы: [ADR](decision-records/adr/README.md). Здесь не пересказывать - ссылаться.
