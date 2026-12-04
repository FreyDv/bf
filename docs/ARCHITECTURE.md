# Архитектура

> Как система **построена**: структура и границы. Поведение - в [спеках](../specs/), причины - в [ADR](decision-records/adr/README.md). Изменение компонента или границы меняет этот файл в том же PR.

## Overview

Модульный монолит на NestJS и Next.js в одном pnpm-монорепо (ADR-008), backend по Domain-Driven Hexagon ([`architecture-rules.md`](../.claude/rules/architecture-rules.md), ADR-002). Работает в Kubernetes DigitalOcean (кластер `malinina`, ADR-023). Бизнес-модулей пока нет: в backend только `health`, `logging` и persistence-модели outbox (`deo`) и heartbeat CDC.

## Diagrams - the C4 model

- **Context (уровень 1):** [персоны](personas.md), ChatGPT через MCP (BDR-001), OpenAI (ADR-032), DO Spaces (ADR-033) - диаграмма с первой спекой.
- **Container (уровень 2):** таблица в Components.
- **Component (уровень 3):** модули backend по STR-6: срезы `commands/`, `queries/`, слои `domain`, `application`, `infrastructure`, driving adapters.
- **Code (уровень 4):** не рисуется; истина - код и спеки.

## Components

| Контейнер | Что делает | Решение |
|---|---|---|
| `frontend` | Next.js, `/` на `malinina.ca`; данные с backend через tRPC и `@bf/contracts` | ADR-010, ADR-011, ADR-012 |
| `backend` | NestJS, `/api` на `malinina.ca`; tRPC на `/api/trpc`; Job миграций перед выкатом | ADR-009, ADR-012, ADR-019 |
| `bfdb` | DO Managed PostgreSQL 18, база `bf`, схема `app`, один логин `doadmin` | ADR-018 |
| Debezium Server | WAL `bfdb` -> NATS: outbox `app.deo` в стрим `BF`, изменения таблиц в `CDC` | ADR-020, ADR-021 |
| NATS JetStream | события и задачи воркеров, `nats://nats.bf.svc:4222` | ADR-022 |
| Traefik | ingress за балансировщиком DO (TLS на балансировщике), заголовки, лимиты | ADR-027 |
| Мониторинг | Prometheus, Grafana (`log.malinina.ca`, алерты в Telegram), blackbox, `postgres_exporter`; Loki и Alloy - OBS-2 | ADR-016, ADR-017 |

## Boundaries and invariants

- Зависимости внутрь, домен без фреймворков и ввода-вывода, модули общаются через `public/`, порты или сообщения (ADR-002). Проверка - `pnpm deps` и шаг CI `Architecture boundaries` (ENF-1, ADR-013).
- Общий код - только пакеты `packages/*`, приложения друг друга не импортируют (ADR-008 п. 5); shared kernel - `@bf/kernel` (ADR-013).
- Фильтры query - QRY (ADR-014).
- Команда - одна транзакция; события пишутся в outbox в ней же (ADR-020).

## Data

- Postgres `bfdb` - единственное хранилище состояния; Drizzle, persistence-модель отдельно от домена (ADR-018); миграции только вперёд (ADR-019); DDL - `database/schema/`.
- Медиа - приватные бакеты DO Spaces (ADR-033).
- Тома кластера (NATS, Prometheus, Grafana) - `deploy/volumes/` (ADR-023).

## Integrations

- ChatGPT через MCP - отдельный driving adapter к тем же командам и запросам (ADR-012 п. 4); пока не построен.
- OpenAI - через порт модуля (ADR-032); пока не используется.

## Runtime and deploy

- Одно окружение `production`: namespace `bf`, один хост `malinina.ca` (ADR-027).
- GitOps: ArgoCD из `deploy/argocd/`, общий чарт `deploy/charts/app`, значения в `deploy/apps/<app>/` (ADR-026); тег образа коммитит бот после CI (ADR-025, ADR-026).
- Секреты - Sealed Secrets (ADR-028). Облачный слой - [runbooks](runbooks/).
- Локально - `compose.yaml` (ADR-029).

## Key decisions

Индекс и группы: [ADR](decision-records/adr/README.md). Здесь не пересказывать - ссылаться.
