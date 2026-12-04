# ADR-004: Рабочий язык

| | |
| --- | --- |
| **Status** | Accepted |
| **Date** | 2026-11-05 |
| **Author** | владелец |
| **Decided by** | владелец |
| **Tags** | conventions, language |

## Context
- Язык в стандарте - настройка, не ограничение; его решают по типу артефакта и записывают в `AGENTS.md`.

## Options considered
| Развилка | Выбрано | Отклонено и почему |
| --- | --- | --- |
| Язык | разделение по типу артефакта | всё по-английски или всё по-русски: одно правило не подходит всем читателям |

## Decision
1. Английский: код, идентификаторы, имена файлов и папок, коммиты, PR, вывод CI и гардов, инструкции агента (`AGENTS.md`, `CLAUDE.md`, `.claude/**`, `CONTRIBUTING.md`, `SECURITY.md`), `docs/standards/**`.
2. Русский: спеки, записи решений, `PRODUCT.md`, персоны, бэклог, discovery, идеи, runbooks, принципы, архитектура.
3. Синтаксис, который читают скрипты (маркеры `[NEEDS ...]`, заголовки, которые читают гарды, идентификаторы намерений), не переводится.
4. Владелец и агент общаются по-русски.

## Consequences
- Плюс: одно правило на тип артефакта.
- Минус: часть справочных документов (`docs/standards/README.md` и др.) на английском.

## Confirmation
- Ревью. Маркеры `[NEEDS ...]` читают `scripts/self-verify.mjs` и `scripts/spec/check-spec-clarified.sh`: переведённый маркер они не видят, поэтому п. 3.

## Revisit when
- В команду приходит человек, не читающий по-русски.

## Related
- ADR-001; `AGENTS.md` (Conventions), `docs/standards/vendor/repository-standards-core/method/working-language.md`.
