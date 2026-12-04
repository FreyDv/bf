# ADR-003: Ветвление: trunk-based, rebase, squash-merge

| | |
| --- | --- |
| **Status** | Accepted |
| **Date** | 2026-11-05 |
| **Author** | владелец |
| **Decided by** | владелец: «хочу squash-merge» |
| **Tags** | delivery, release-strategy |

## Context
- Развилка «ветвление и способ слияния» требует записи (R23, R7).
- Путь стандарта по умолчанию - rebase-merge с самостоятельными коммитами; squash-merge допустим, если записан.

## Options considered
| Развилка | Выбрано | Отклонено и почему |
| --- | --- | --- |
| Слияние в `main` | squash-merge | rebase-merge: владелец отклонил |

## Decision
1. Короткоживущие ветки от `main`; PR строится на `main`, не на ветке другого PR.
2. Ветка обновляется rebase-ом; `main` в неё не вливается.
3. В `main` - squash-merge, один коммит на PR.
4. Чужую ветку не переписывать.
5. Релизы режет владелец; поддерживаемых релизных линий нет.
6. Откат: деплой - `git revert` (ADR-026); схема БД только вперёд (ADR-018, ADR-019).

## Consequences
- Плюс: история `main` - один законченный коммит на PR.
- Минус: отдельные коммиты ветки в `main` не попадают.

## Confirmation
- Ruleset `main` на GitHub: PR обязателен, разрешён только squash, force-push и удаление `main` запрещены; ветка удаляется после слияния. Команды проверки - `docs/runbooks/github-settings.md`.

## Revisit when
- Появляются соавторы (профиль scale).
- Нужна история `main` для `git bisect` по шагам.

## Related
- ADR-005 (слияние делает агент), ADR-026; `SPEC.md` R23, standard ADR-026; `docs/runbooks/github-settings.md`.
