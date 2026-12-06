# ADR-010: Frontend: Next.js и BlueprintJS

| | |
| --- | --- |
| **Status** | Accepted |
| **Date** | 2026-11-11 |
| **Author** | владелец |
| **Decided by** | владелец |
| **Tags** | stack, frontend, framework, ui |

## Context
- Один язык на FE и BE (ADR-007); контракт FE-BE - tRPC (ADR-012).
- Публичные страницы должны индексироваться поисковиками.
- Владелец уже работает с React и Next.js и хочет BlueprintJS (https://blueprintjs.com/docs/#blueprint).
- Строгая CSP на nonce требует рендеринга каждой страницы на запрос (ADR-011).

## Options considered
| Развилка | Выбрано | Отклонено и почему |
| --- | --- | --- |
| Фреймворк | Next.js с React | другие не сравнивались: выбор владельца по привычному стеку и SSR |
| UI-библиотека | BlueprintJS | другие не сравнивались: выбор владельца, готовые компоненты для плотных интерфейсов |

## Decision
1. Frontend - Next.js с React, TypeScript (ADR-007); отдельное приложение на продукт - `apps/malfe`, `apps/cpfe` (ADR-008), `output: 'standalone'` из базового конфига `@bf/next-config` (ADR-008 п. 8).
2. Публичные страницы рендерятся на сервере ради SEO; пока CSP на nonce - на каждый запрос, без статической генерации (ADR-011).
3. Данные с backend - через tRPC-клиент и пакет `@bf/contracts` (ADR-012).
4. Компоненты UI - BlueprintJS (`@blueprintjs/*`), только во frontend-приложениях и пакетах их каркаса (ADR-008 п. 8); точные версии с кулдауном (ADR-006).
5. Domain, application и backend UI-библиотеку не импортируют (DEP-3, DEP-5).
6. Тема и стили Blueprint подключаются один раз в корневом layout приложения; когда появятся, - своим пакетом каркаса, не в `@bf/next-csp` (ADR-008 п. 8: пакет на тему).

## Consequences
- Плюс: общие типы с backend без генерации клиента; SSR из коробки; базовые компоненты не пишем сами.
- Минус: две модели сборки в монорепо (Next.js и Nest).
- Минус: компоненты Blueprint клиентские - им нужна граница `'use client'`; свой стиль Blueprint, отход от него - работа над темой.

## Confirmation
- Ревью. `pnpm deps` ловит импорт UI-библиотеки в domain (`dep-3-domain-no-libraries`, ADR-013). tRPC-клиент и Blueprint ещё не установлены.

## Revisit when
- Публичные страницы не нужны и SSR не используется.
- Next.js меняет лицензию или модель развёртывания так, что она не работает в кластере (ADR-023).
- Blueprint не поддерживает текущие React или Next.js и поддержка не ожидается.
- Публичные страницы не проходят по SEO или скорости из-за клиентского бандла Blueprint.

## Related
- ADR-006, ADR-007, ADR-008, ADR-011, ADR-012, ADR-013, ADR-023.
