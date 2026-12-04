# ADR-007: Язык и рантайм

| | |
| --- | --- |
| **Status** | Accepted |
| **Date** | 2026-11-06 |
| **Author** | владелец |
| **Decided by** | владелец |
| **Tags** | stack, language, runtime |

## Context
- Владелец хочет один язык на backend и frontend, Node, который сам запускает TypeScript, и ESM.
- Node запускает `.ts` срезанием типов: типы не проверяет, `enum` и parameter properties не поддерживает.
- Nest опирается на декораторы и `emitDecoratorMetadata` (ADR-009): приложение нативно не запустить.
- TypeScript 7 несовместим с Nest CLI: у него нет программного API.

## Options considered
| Развилка | Выбрано | Отклонено и почему |
| --- | --- | --- |
| Язык | TypeScript strict на Node, pnpm | Java/Kotlin: нет пути стандарта, тяжело одному; Python: слабее типизация и инструменты границ |

## Decision
1. Backend и frontend - TypeScript 6.x, `strict` плюс `noUncheckedIndexedAccess`, `noImplicitOverride` (в `packages/config/tsconfig/base.json`).
2. TypeScript 7 не берём, пока Nest CLI его не поддерживает.
3. Рантайм - Node 26 LTS; версия - в `.nvmrc`, `engines` ей соответствует.
4. Модули - ESM (`"type": "module"`).
5. Менеджер пакетов - pnpm (версия и хеш - ADR-006).
6. Приложения собираются в JS: backend - `tsc` в `dist/`, запуск `node dist/main.js`; frontend - `next build`, `output: 'standalone'`.
7. Скрипты, CI и утилиты - `.ts`, запуск `node file.ts`, без `enum` и parameter properties; типы проверяет `tsc --noEmit`.
8. Path aliases не используем: под ESM они ломаются.

## Consequences
- Плюс: один язык и общие типы между FE и BE; скрипты запускаются одинаково локально и в CI.
- Минус: два режима запуска TS (сборка и нативный); TS 7 откладывается.

## Confirmation
- `.nvmrc` и `engines` в `package.json`; `pnpm image:pins check` сверяет тег `node` образов с `.nvmrc` (ADR-025); `pnpm typecheck` в CI.

## Revisit when
- Nest CLI поддерживает TypeScript 7.
- Node поддерживает декораторы и метаданные без сборки.

## Related
- ADR-006, ADR-008, ADR-009, ADR-010, ADR-025.
