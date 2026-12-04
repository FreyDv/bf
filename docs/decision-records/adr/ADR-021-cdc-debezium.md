# ADR-021: События: CDC через Debezium

| | |
| --- | --- |
| **Status** | Accepted |
| **Date** | 2026-12-04 |
| **Author** | владелец |
| **Decided by** | владелец, 2026-11-07..12-04: «просто стрим BF и стрим CDC»; «1 слот»; источник алерта тишины CDC - 2026-12-04 |
| **Tags** | events, cdc, debezium, nats, database |

## Context
- Событие наружу пишется в одной транзакции с агрегатом и уходит после коммита (DOM-IE1, APP-11, ADR-020).
- Проба `bfdb` 2026-11-07: `wal_level=logical`, слот `pgoutput` и публикация `FOR TABLE` создаются; `FOR ALL TABLES` и `FOR TABLES IN SCHEMA` требуют суперпользователя (42501); `max_replication_slots=20`; `max_slot_wal_keep_size=-1` - предела на удерживаемый WAL нет.
- Один Debezium читает один слот, но пишет в любые subject; два стрима NATS не делят subject; имя слота уникально на сервер.

## Options considered
| Развилка | Выбрано | Отклонено и почему |
| --- | --- | --- |
| Транспорт | Debezium по WAL | опрос outbox в приложении: задержка, не видит таблиц, которые пишет не приложение |
| Слоты | один слот, один Debezium | два слота: два процесса Debezium |
| Имя слота | `<база>_slot` | `bf_slot` везде: второй Postgres локально или без CDC на `bf_dev` |
| Состав публикации | все таблицы `app` сами | явный список: забытая таблица молча не публикуется; режим `filtered`: не виден в ревью |
| Стримы | `BF` и `CDC` | один `BF`: бизнесовое и служебное в одной куче |
| Смещения | таблица в схеме `debezium` | файл на PVC: второй том; в `app`: исключать из публикации |
| Развёртывание | Deployment | Debezium Operator: ещё один компонент кластера |

## Decision
### Слот и публикация
1. Транспорт событий из Postgres - Debezium Server по WAL (`pgoutput`), без relay в приложении; тот же коннектор отдаёт изменения таблиц (CDC).
2. Один слот и публикация того же имени - `current_database() || '_slot'`: `bf_slot` на `bfdb`, `bf_dev_slot` и `bf_test_slot` локально и в CI. Создаёт миграция `0002_slot.nTx.sql` (ADR-019): только если слота нет, существующий не трогает.
3. Публикация - все таблицы схемы `app` плюс `public.cdc_heartbeat`, форма `FOR TABLE`; схемы `debezium` и `migrations` не входят. Её пересобирает `repeatable/publication.sql` на каждом прогоне миграций.
4. `REPLICA IDENTITY FULL` на всех таблицах `app`, кроме `deo` (у неё - первичный ключ); ставит тот же повторяемый шаг, только где отличается.

### Объекты в базе
5. `app.deo`: `seq bigserial` PK; `event_id uuid NOT NULL UNIQUE`; `aggregate_type text`, `aggregate_id uuid`, `subject text`, `version bigint`, `schema_version integer`, `payload jsonb`, `occurred_at timestamptz` (задаёт код), `correlation_id uuid` (вне запроса `record` создаёт новый) - все `NOT NULL`; `causation_id uuid`, `user_id uuid` - `NULL`. Других индексов нет.
6. У `deo.subject` - `CHECK (subject ~ '^[A-Z][A-Z0-9_]*\.(CREATED|UPDATED|DELETED)\.[A-Z][A-Z0-9_]*$')` (формат - ADR-020).
7. `deo` только дописывается: код только вставляет, правами базы это не закреплено (ADR-018). Уборка старых строк - новое решение.
8. `public.cdc_heartbeat`: `id smallint PRIMARY KEY CHECK (id = 1)`, `ts timestamptz NOT NULL`; миграция вставляет строку `id = 1`.
9. `debezium.debezium_offsets` - по DDL Debezium (`JdbcOffsetBackingStore`), схема `debezium` - миграцией. Debezium подключается с `currentSchema=debezium` и именем без схемы - и ничего не создаёт.

### Debezium Server
10. Один файл настроек `deploy/debezium/application.properties` для кластера и `compose.yaml`; отличия среды - переменные `DEBEZIUM_SOURCE_*`.
11. Коннектор PostgreSQL, `plugin.name=pgoutput`, `publication.autocreate.mode=disabled`, `snapshot.mode=no_data`; списка таблиц нет - читает всё, что в публикации.
12. Вход - `doadmin` (ADR-018), соединение прямое на 25060, не через пул; пароль - SealedSecret `debezium` (`deploy/debezium/secret.yaml`, ADR-028); `verify-full` по CA из значений чарта.
13. Выход - sink `nats-jetstream`, `create-stream=false`: стримы существуют до запуска (ADR-022).
14. Чарт `deploy/debezium` (Application `debezium`, namespace `bf`, метка `app.kubernetes.io/name=debezium`): `replicas: 1`, больше одной чарт не рисует, стратегия `Recreate`; хеши настроек и секрета в аннотациях перезапускают под.
15. Образ `quay.io/debezium/server` по дайджесту (ADR-006), сейчас `3.7.0.Final`; `ENABLE_DEBEZIUM_SCRIPTING=true` (маршрутизатор outbox с 3.7 в `lib_opt`).

### Стримы и маршрут
16. `BF` - доменные события из `deo`; subject - список агрегатов (`ORDER.>`, ...) в `deploy/nats-streams/streams/BF.json`, агрегат добавляется вместе с первым событием; пока - заглушка `BF`. `CDC` - `bf.>`. Лимиты - ADR-022.
17. `EventRouter` только для `bf.app.deo` (предикат `TopicNameMatches`): subject из колонки `subject`, `payload` раскрывается, ключ - `aggregate_id`, `event_id` - заголовок `Nats-Msg-Id` (строка JSON в кавычках, консьюмер их снимает).
18. Удаления строк `deo` маршрутизатор отбрасывает, изменения пишет в лог предупреждением; в `CDC` строки `deo` не идут.
19. Остальные таблицы - в `CDC` на `bf.<схема>.<таблица>`, операция в теле; отметок транзакций и `pg_logical_emit_message` нет.
20. Heartbeat: раз в минуту `UPDATE public.cdc_heartbeat SET ts = now() WHERE id = 1` (`heartbeat.action.query`) - изменение приходит в `CDC` на `bf.public.cdc_heartbeat`, слот движется и при пустой базе. Служебное сообщение Debezium - `bf.debezium.bf` (`topic.heartbeat.prefix` + `topic.prefix`), тоже в `CDC`.

### Алерты и проверка
21. WAL слота: предупреждение больше 5 GiB, критичный больше 15 GiB - `bfdb-slot-wal-warning`, `bfdb-slot-wal-critical` по `pg_replication_slots_pg_wal_lsn_diff{slot_name="bf_slot"}` (`postgres_exporter`, ADR-017).
22. Тишина CDC: `cdc-heartbeat-stale` - номер последнего сообщения стрима `CDC` не менялся 5 минут (`nats_stream_last_seq`); нет данных - тоже алерт.
23. Отставание потребителя стрима - порог с владельцем, когда появится первый потребитель.
24. Debezium остановлен (`replicas: 0`) - слот копит WAL; на критичном алерте - поднять Debezium или владелец удаляет слот вручную и создаёт заново оператором `0002_slot.nTx.sql` (runbook); изменения между ними теряются.
25. Доставка проверяется в CI на `bf_test` (`pnpm cdc:test`): изменение таблицы доходит до `CDC`, строка `deo` - до своего стрима с subject и `Nats-Msg-Id`; в кластере - постоянный heartbeat (п. 22).

## Consequences
- Плюс: события сразу после коммита; один механизм на outbox и CDC; коннектору не нужны DDL и том.
- Плюс: `BF` без служебного; новая таблица `app` попадает в `CDC` сама; heartbeat постоянно проверяет цепочку.
- Минус: слот держит WAL без предела - остановленный Debezium заполняет диск `bfdb`; одна реплика - простой копит WAL.
- Минус: новый агрегат - правка subject стрима `BF`, иначе публикация его события падает.
- Минус: `FULL` пишет в WAL всю старую строку на каждое изменение и удаление; `deo` растёт без уборки.

## Confirmation
- `pnpm cdc:test` (`apps/backend/test-cdc/delivery.test.ts`, шаг `CDC delivery` в `.github/workflows/ci.yml`) на `bf_test` под `doadmin`: строка `deo` - в стрим на свой subject с `Nats-Msg-Id`; изменение таблицы - в `CDC` на `bf.app.<таблица>`; `deo` в `CDC` нет.
- `pnpm charts:test` (`scripts/charts.test.ts`, чарт `debezium`): `Recreate`, одна реплика, `doadmin` с `verify-full`, `<база>_slot`, маршрут outbox, тот же файл в compose.
- Алерты - `deploy/monitoring/grafana-values.yaml`; `cdc-heartbeat-stale` проверен остановкой Debezium 2026-12-04 (runbook `bfdb-postgres.md`).

## Revisit when
- Failover теряет слот, или слот хоть раз заполнил диск базы; поведение при потерянной `off`-транзакции (ADR-018) не проверено.
- Нужна уборка `deo` или её размер подходит к 10% диска базы.
- Debezium не успевает за записью, или одному слоту нужны два независимых потребителя (тогда Operator).
- База уходит с DO, DO меняет логическую репликацию или даёт суперпользователя (`FOR TABLES IN SCHEMA`).

## Related
- ADR-017, ADR-018, ADR-019, ADR-020, ADR-022, ADR-028, ADR-029; `docs/runbooks/bfdb-postgres.md`, `docs/runbooks/malinina-kubernetes.md`.
