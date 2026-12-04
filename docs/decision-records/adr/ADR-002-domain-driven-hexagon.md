# ADR-002: Domain-Driven Hexagon - обязательная архитектура backend

| | |
| --- | --- |
| **Status** | Accepted |
| **Date** | 2026-11-05 |
| **Author** | владелец |
| **Decided by** | владелец |
| **Tags** | architecture, enforcement |

## Context
- Владелец потребовал, чтобы каждый backend безусловно следовал правилам Sairyss/domain-driven-hexagon и ИИ не мог от них отойти ни при планировании, ни при реализации.
- Источник сам называет свои правила рекомендациями и предупреждает, что для простого CRUD архитектура избыточна.

## Options considered
| Развилка | Выбрано | Отклонено и почему |
| --- | --- | --- |
| Сила правил | все рекомендации README - нумерованные правила без привязки к стеку, грузятся в каждую сессию, проверяются машиной | рекомендация и ссылка на пример: владелец отклонил |

## Decision
1. Правила - `.claude/rules/architecture-rules.md` (группы PRG, STR, DEP, APP, DOM, VAL, ERR, ADP, INF, ENF, TST).
2. Протокол сессии - `.claude/rules/ai-protocol.md` (AIP-1..6); оба файла грузятся в каждую сессию.
3. Каждый план backend содержит раздел `Architecture conformance` (AIP-2).
4. Конфликт с правилом - остановка, а не решение на месте (AIP-1, AIP-4).
5. Отклонение - только ADR с идентификатором правила, модулем и причиной.
6. Границы проверяет инструмент в CI (ENF-1, ADR-013); без него backend-код не пишется.
7. Классификация PRG-1/PRG-2 не даёт применять всё слепо к модулям-CRUD.

## Consequences
- Плюс: правила проверяет машина, а не память; план обязан показать соответствие.
- Минус: больше файлов и отображений; сдерживается PRG-3/PRG-4 (никаких абстракций впрок).

## Confirmation
- `pnpm deps` (шаг `Architecture boundaries` в `.github/workflows/ci.yml`, ENF-1); ревью по AIP-6 навыком `ddd-review`; раздел `Architecture conformance` в каждом плане.

## Revisit when
- Модуль оказывается чистым CRUD без бизнес-правил: исключение отдельным ADR по PRG-2.
- Появляется второй стек backend.

## Related
- ADR-001, ADR-013; `.claude/rules/architecture-rules.md`, `.claude/rules/ai-protocol.md`, `docs/standards/domain-driven-hexagon/`.
