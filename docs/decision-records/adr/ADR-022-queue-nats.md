# ADR-022: Очередь: NATS JetStream

| | |
| --- | --- |
| **Status** | Accepted |
| **Date** | 2026-11-16 |
| **Author** | владелец; агент (сетевая политика) |
| **Decided by** | владелец (брокер и топология, 2026-11-07); агент по поручению владельца (сетевая политика, 2026-11-16) |
| **Tags** | stack, queue, events, nats, security |

## Context
- Очередь нужна событиям из Debezium (ADR-021) и задачам воркеров (ADR-008); брокер назвал владелец, другие не сравнивались.
- У NATS нет аутентификации (ADR-030): кто доходит до порта 4222, решает только сетевая политика.
- У стороннего чарта `nats` нет ключа `networkPolicy`, есть `extraResources`.

## Options considered
| Развилка | Выбрано | Отклонено и почему |
| --- | --- | --- |
| Топология | 1 реплика, файловое хранилище на PVC | 3 реплики: втрое подов и томов без требования доступности; без диска: перезапуск теряет события |
| Место политики | `extraResources` Application `nats` | отдельный файл в `deploy/argocd/`: там каждый файл - Application |
| Селектор сервера | `name`, `instance` и `component: nats` | без `component`: попадают `nats-box` и тестовый под Helm |
| Типы политики | только `Ingress` | `Egress`: закрыл бы DNS, выход не ограничивается (ADR-030) |

## Decision
### Брокер
1. NATS JetStream в кластере, namespace `bf`: одна реплика, без кластера NATS, файловое хранилище на PVC 10Gi `do-block-storage-retain` (ADR-023).
2. Один JetStream на события (ADR-021) и задачи воркеров (ADR-008).
3. Сторонний чарт `nats` с точной версией (сейчас 2.15.2) в `deploy/argocd/nats.yaml` (ADR-026, ADR-006); образы - те, что везёт версия чарта; `prune: false`.
4. Адрес клиентов - `nats://nats.bf.svc:4222`; Service только ClusterIP.
5. Стримы создаёт не чарт, а `deploy/nats-streams` (ADR-021).
6. `nats-box` включён: CLI для проверок владельца.
7. Клиентская библиотека Node входит в это решение; пакет и версия - при первом использовании (ADR-006).

### Кто подключается
8. `NetworkPolicy` `nats` в `extraResources`: `podSelector` `app.kubernetes.io/name: nats`, `instance: nats`, `component: nats`; `policyTypes: [Ingress]`, без `egress`.
9. 4222/TCP: поды `bf` с `app.kubernetes.io/name` из [`malfbe`, `cpbe`, `debezium`, `nats-streams`] и `nats-box`; пустого источника нет.
10. 7777/TCP (exporter метрик): только namespace `monitoring` (`kubernetes.io/metadata.name`, ADR-017).
11. 8222 и 6222 другим подам закрыты; пробы kubelet идут с узла и проходят.
12. Job миграций и CronJob релизов `malfbe` и `cpbe` несут метку своего релиза и допущены.
13. Метка `app.kubernetes.io/name=debezium` в `bf` - договор: без неё Debezium не подключится; её несут оба релиза, `debezium-mal` и `debezium-cp` (ADR-021 п. 14).
14. Новый клиент добавляет имя своего релиза в список п. 9 в `deploy/argocd/nats.yaml`.
15. Удалённая из values политика остаётся в кластере (`prune: false`): `kubectl -n bf delete networkpolicy nats` руками.
16. Политика не проверяет клиента внутри допущенных подов (ADR-030).

## Consequences
- Плюс: дёшево; один компонент на две задачи; данные переживают перезапуск пода и пересборку кластера (ADR-023).
- Минус: один узел: пока под не поднялся, доставки нет, Debezium стоит, слот копит WAL (ADR-021).
- Минус: бэкапа стрима нет: потеря тома - потеря непрочитанных сообщений.
- Минус: метка - единственный признак клиента.

## Confirmation
- `scripts/charts.test.ts` (`pnpm charts:test`), блоки `nats Application` и `NetworkPolicy`; `pnpm charts` рендерит чарт с этими values.
- Кластер: «Проверка доступа (NetworkPolicy)» в `docs/runbooks/malinina-kubernetes.md`.
- e2e и `pnpm cdc:test:<backend>` - против настоящего NATS из `compose.yaml` (ADR-024, ADR-029).

## Revisit when
- Требование доступности, которое один под не держит, или сообщения потеряны вместе с томом.
- Данные не помещаются на том (замер 2026-12-04 - runbook `malinina-kubernetes.md`, «Замеры»).
- Для одной из двух задач JetStream перестаёт подходить.
- Клиент с другими метками, в другом namespace или вне кластера (ADR-030).
- Чарт `nats` получил свой ключ `networkPolicy`.

## Related
- ADR-006, ADR-008, ADR-017, ADR-021, ADR-023, ADR-024, ADR-026, ADR-029, ADR-030.
- `docs/runbooks/malinina-kubernetes.md` (NATS JetStream, «Замеры»).
