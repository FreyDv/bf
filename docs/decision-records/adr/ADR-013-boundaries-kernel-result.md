# ADR-013: Границы архитектуры, shared kernel, Result

| | |
| --- | --- |
| **Status** | Accepted |
| **Date** | 2026-11-13 |
| **Author** | владелец; агент |
| **Decided by** | владелец (dependency-cruiser, neverthrow); kernel и правила пакетов - агент по поручению владельца (ADR-005) |
| **Tags** | architecture, boundaries, enforcement, errors |

## Context
- ENF-1 требует машинной проверки DEP-2 в CI; ERR-2 - типа результата для бизнес-исходов; ENF-4 - малого shared kernel без домена.
- `dep-3-domain-no-libraries` запрещает в `domain/` любой npm-импорт, но импорт workspace-пакета под него не подпадает.
- `dep-5-modules-only-through-public` считает чужим модулем каждую папку в `apps/<backend>/src/` (`malbe`, `cpbe`).
- `Result` - значение, не тип: пакет с ним собирается в `dist`, Node не исполняет `.ts` из `node_modules`.
- `options.exclude` с `dist/` убирает из графа и цель импорта: правила не видят ни пакет workspace, ни npm-библиотеку со входом в `dist/`.

## Options considered
| Развилка | Выбрано | Отклонено и почему |
| --- | --- | --- |
| Инструмент границ | dependency-cruiser | eslint-plugin-boundaries: слабее циклы (DEP-9) и суффиксы |
| Тип результата | neverthrow | свой `Result` в kernel: свой код и тесты |
| Где kernel | пакет `packages/kernel` | папка в `apps/<backend>/src/`: `dep-5` считает её чужим модулем |
| Откуда `Result` в domain | реэкспорт из `@bf/kernel` | прямо из neverthrow: исключение из `dep-3`, домен зависит от библиотеки |
| Что из `packages/` в domain | белый список: kernel | чёрный список: новый пакет проходит молча |
| `dist/` пакетов в графе | лист через `doNotFollow` | `exclude`: импорт не виден; полный разбор: собранный код судят правила исходников |

## Decision
### Проверка границ
1. Границы проверяет dependency-cruiser 18.7.2; конфиг `.dependency-cruiser.mjs` в корне; `pnpm deps` (`depcruise apps packages`) из корня, вне Turborepo.
2. Правила: DEP-2 по папкам и суффиксам (STR-7), DEP-3, DEP-5, DEP-8, DEP-9; правила QRY - ADR-014; исключения для тестовых файлов - ADR-015.
3. Нарушение красит шаг CI `Architecture boundaries` и pre-commit `boundaries`; конфиг не ослабляется без ADR с ID правила (ENF-1).
4. Каждое правило доказано фикстурой в `scripts/boundaries.test.ts` (`pnpm deps:test`); правка конфига идёт вместе с фикстурой.
5. `dist/` пакетов - лист графа: `doNotFollow` = `node_modules`, `^packages/[^/]+/dist/`; `exclude` = `^apps/[^/]+/dist/`, `.next`, `coverage`.
6. Из `domain/` любого приложения, тесты включительно, в `packages/` - только `packages/kernel/` (`domain-packages-only-kernel`); по пути, поэтому и по имени, и относительным путём.

### Shared kernel и Result
7. Shared kernel - `packages/kernel` (`@bf/kernel`), собран в `dist`; состав по ENF-4, сейчас `Result`, `Ok`, `Err`, `ok`, `err`, порты `Logger` и `RequestContext` (ADR-016); `AggregateRoot`, `AggregateEvent`, `DomainEvent`, `Command`, `Query`, интерфейсы обработчиков, порты `TransactionManager`, `DomainEventRecorder`, `Clock`, `IdGenerator` (ADR-020); `@bf/kernel/testing` - двойники портов в памяти (TST-5); двойник транзакции ведёт одну команду за раз, потому что kernel собирается без типов Node (`types: []`).
8. Kernel импортирует из npm только `neverthrow` (тесты - ещё `vitest`), из workspace ничего: `kernel-is-domain-free`, `kernel-npm-only-neverthrow`, `kernel-tests-only-neverthrow-and-vitest`; новая библиотека - новая запись.
9. Бизнес-исход - `Result` из neverthrow 8.2.0 (ERR-2); технические ошибки бросаются (ERR-3).
10. `domain/` берёт `Result` только из `@bf/kernel`, никогда из `neverthrow`; kernel - единственный пакет с зависимостью `neverthrow`; исключения из `dep-3` для kernel нет.
11. Отступление от DEP-6 для всех модулей: `Result` реэкспортируется, не оборачивается; причина - ERR-2 и отказ от своего типа (п. 9).

## Consequences
- Плюс: нарушение границы не сливается; новый пакет в `packages/` недоступен домену по умолчанию.
- Плюс: один импорт `Result`; смена источника трогает kernel и импорты, а не зависимости доменов.
- Минус: API neverthrow (`andThen`, `ResultAsync`) расходится по коду через реэкспорт; замена библиотеки - не правка одного пакета.
- Минус: neverthrow без релиза после 8.2.0 (2025-02-21).
- Минус: собранный `dist/` не проверяется, только ребро к нему; форма `packages/<имя>/dist/` зашита в конфиг.
- Минус: встроенные модули Node в kernel правилом не ограничены, держит ревью.

## Confirmation
- `pnpm deps` и `pnpm deps:test`: шаги CI `Architecture boundaries`, `Boundary rules fire on violations`; pre-commit `boundaries`, `boundary rules fire on violations`.
- Фикстуры `scripts/boundaries.test.ts`: kernel из domain разрешён (из исходников и из `dist/`), `neverthrow` и `@bf/contracts` из domain отклонены, `dist/` остаётся листом, kernel не импортирует иного.
- Ревью `ddd-review` (AIP-6.2, AIP-6.5, AIP-6.8): `Result` из `@bf/kernel`, конфиг не ослаблен.

## Revisit when
- dependency-cruiser не справляется с размером монорепо или перестаёт поддерживаться.
- neverthrow перестаёт поддерживаться или нужен свой тип результата: п. 9-11.
- Kernel нужен npm-пакет кроме neverthrow или встроенный модуль Node (`node:crypto`): п. 8.
- Пакет кладёт сборку не в `packages/<имя>/dist/`: п. 5.
- Домену нужно что-то из пакета кроме kernel (общий тип идентификатора): п. 6.
- Первому модулю не хватает в kernel имён ENF-4 (guard, `Entity`): п. 7.

## Related
- ADR-002, ADR-005, ADR-006, ADR-008, ADR-012, ADR-014, ADR-015, ADR-016, ADR-024.
