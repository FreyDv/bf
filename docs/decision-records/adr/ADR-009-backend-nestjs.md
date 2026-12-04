# ADR-009: Backend: NestJS

| | |
| --- | --- |
| **Status** | Accepted |
| **Date** | 2026-11-06 |
| **Author** | владелец |
| **Decided by** | владелец |
| **Tags** | stack, backend, framework |

## Context
- Node-стандарт предлагает Fastify с DI на плагинах без контейнера.
- Владелец хочет привычный модульный DI и совпадение модулей фреймворка с модулями DDD.
- Nest 12: ESM по умолчанию, Standard Schema (Zod) в декораторах.

## Options considered
| Развилка | Выбрано | Отклонено и почему |
| --- | --- | --- |
| Фреймворк | NestJS 12 | Fastify без контейнера (путь стандарта): DI и структуру модулей собирать вручную |

## Decision
1. Backend - NestJS 12 (отход от Node-стандарта).
2. Декораторы Nest допустимы в application, infrastructure и driving adapters.
3. Domain - чистые классы без Nest (DEP-3, DEP-7); `@nestjs/*` не выходит за composition root и внешние слои.
4. Валидация на границе - Zod через Standard Schema.

## Consequences
- Плюс: DI и модули из коробки; Vitest и ESM поддерживаются самим Nest.
- Минус: тяжелее Fastify; запуск только через сборку (ADR-007); отход от пути стандарта.

## Confirmation
- `pnpm deps`: правило `dep-3-domain-no-libraries` запрещает `domain/` любой npm-пакет, включая `@nestjs/*` (ADR-013).

## Revisit when
- Nest уходит от ESM или тулинга, который мы используем.
- Nest-специфика просачивается в domain.

## Related
- ADR-002, ADR-007, ADR-012, ADR-013; Node-стандарт: `docs/standards/vendor/repository-standards-node/DECISIONS.md`, пункт 5.
