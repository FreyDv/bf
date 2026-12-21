# ADR-034: Отрисовка QR

| | |
| --- | --- |
| **Status** | Accepted |
| **Date** | 2026-12-20 |
| **Author** | агент |
| **Decided by** | владелец, 2026-12-20 |
| **Tags** | stack, checkpoints |

## Context
- `cpbe` отдаёт QR таблички Spot в SVG (печать на металле) и PNG (`spot.generateQr`, [спека](../../../specs/spot-lifecycle/spec.md#interface-contracts)).
- Кодирование QR (маски, коррекция ошибок) своим кодом не пишется (DEP-10).
- Критерий приёмки: декодирование SVG и PNG даёт адрес точки.

## Options considered
| Вариант | За | Против |
| --- | --- | --- |
| `@paulmillr/qr` + свой PNG на `node:zlib` | ноль зависимостей; SVG и декодер в пакете | PNG (~30 строк упаковки ч/б растра) - свой код |
| `qrcode` | SVG и PNG из коробки | тянет `yargs`, `pngjs`, `dijkstrajs` (~15 пакетов), выпуск 2024 |
| только SVG | меньше кода | меняет согласованный контракт `format` |

## Decision
1. QR кодирует `@paulmillr/qr` (точная версия, кулдаун, ADR-006): матрица модулей и SVG.
2. PNG собирает адаптер из той же матрицы: 8-битный grayscale, `node:zlib`, `node:zlib.crc32`; без сторонней библиотеки.
3. Пакет импортирует только `infrastructure/` (`pnpm deps`); модуль `spot` видит порт отрисовки (APP-12).
4. Декодер пакета - только в тестах.

## Consequences
- Плюс: одна зависимость без транзитивных.
- Минус: PNG-упаковка - свой код, её держит тест декодированием.

## Confirmation
Тест адаптера декодирует SVG и PNG и сравнивает с `https://cp.malinina.ca/spot/{spotId}`; правило `pnpm deps` и фикстура в `scripts/boundaries.test.ts`.

## Revisit when
Понадобится формат, которого нет в пакете (PDF, логотип в центре), или пакет перестанет обновляться при найденной уязвимости.

## Related
ADR-006, ADR-013, ADR-027, BDR-003; спека `spot-lifecycle`.
