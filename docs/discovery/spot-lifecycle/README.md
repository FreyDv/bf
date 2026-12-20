# Жизненный цикл QR-таблички - discovery dossier

**Summary.** Как подготовить, опубликовать и перенести точку checkpoints, сохранив напечатанный QR.
[Черновик](../../../specs/spot-lifecycle/spec.md) фиксирует права на точку. Границы продукта открыты (CP-1).

**Last reconciled:** `2026-12-16 (specs/spot-lifecycle @ working tree)`

## Entries

| Date | Kind | Source | Touches | State | Outcome |
|---|---|---|---|---|---|
| 2026-12-15 | `document` | [Предложение владельца](2026-12-15-owner-proposal.md) | `customer-access`, `CP-1`, `CPAUTH-1`, медиа | `folded-into-spec` | BDR-003, [specs/spot-lifecycle](../../../specs/spot-lifecycle/spec.md) |
| 2026-12-16 | `thread` | [Сюрпризы на точках](2026-12-16-owner-surprise-idea.md) | `CP-1`, `SPEC-3`, ADR-033 | `folded-into-spec` | [specs/spot-lifecycle](../../../specs/spot-lifecycle/spec.md), backlog SPEC-3 |

## Contradictions to resolve

| What disagrees | Source A | Source B |
|---|---|---|
| Схема не показывает сброс заявки при исправлении координат. Владелец подтвердил сброс 2026-12-15, см. Clarifications. | Предложение, §2 | Там же, §4 и §12 |
| В примере отдельные REST-методы и outbox. Для BF форму задают принятые ADR. | Предложение, §6 и §9 | ADR-012, ADR-020, ADR-021 |

## Revisit signals hit

| Record | Signal | Проверка |
|---|---|---|
| [ADR-033](../../decision-records/adr/ADR-033-object-storage.md) | «Нужен CDN или публичные файлы» | Вошедшему посетителю нужны фотографии активной точки. Уточнить способ выдачи до выбора хранилища. Публичный бакет не предполагается. |
