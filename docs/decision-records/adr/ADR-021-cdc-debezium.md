# ADR-021: События: CDC через Debezium

| | |
| --- | --- |
| **Status** | Accepted |
| **Date** | 2026-12-04 |
| **Author** | владелец |
| **Decided by** | владелец, 2026-11-07..12-04: «просто стрим BF и стрим CDC»; «1 слот»; источник алерта тишины CDC - 2026-12-04; две базы, у каждой свои слот и стримы «по образу и подобию» - 2026-12-04 |
| **Tags** | events, cdc, debezium, nats, database |

## Context
- Событие наружу пишется в одной транзакции с агрегатом и уходит после коммита (DOM-IE1, APP-11, ADR-020).
- Проба `bfdb` 2026-11-07: `wal_level=logical`, слот `pgoutput` и публикация `FOR TABLE` создаются; `FOR ALL TABLES` и `FOR TABLES IN SCHEMA` требуют суперпользователя (42501); `max_replication_slots=20`; `max_slot_wal_keep_size=-1` - предела на удерживаемый WAL нет.
- Один Debezium читает один слот, но пишет в любые subject; два стрима NATS не делят subject; имя слота уникально на сервер.
- Две базы `mal` и `cp` (ADR-018): слот и публикация живут в базе, значит, у каждой базы свой слот и свой Debezium.

## Options considered
| Развилка | Выбрано | Отклонено и почему |
| --- | --- | --- |
| Транспорт | Debezium по WAL | опрос outbox в приложении: задержка, не видит таблиц, которые пишет не приложение |
| Слоты | один слот и один Debezium на базу | один Debezium на обе базы: коннектор PostgreSQL читает одну базу |
| Имя слота | `<база>_slot` | одно имя везде: второй Postgres локально или без CDC на dev-базе |
| Состав публикации | все таблицы `app` сами | явный список: забытая таблица молча не публикуется; режим `filtered`: не виден в ревью |
| Стримы | на базу пара: `MAL` и `MAL_CDC`, `CP` и `CP_CDC` | один `BF`: бизнесовое и служебное в одной куче; общие стримы на обе базы: события продуктов вперемешку |
| Смещения | таблица в схеме `debezium` | файл на PVC: второй том; в `app`: исключать из публикации |
| Развёртывание | Deployment; один чарт, релиз на базу | Debezium Operator: ещё один компонент кластера; копия чарта на базу: правка дважды |

## Decision
### Слот и публикация
1. Транспорт событий из Postgres - Debezium Server по WAL (`pgoutput`), без relay в приложении; тот же коннектор отдаёт изменения таблиц (CDC).
2. На базу один слот и публикация того же имени - `current_database() || '_slot'`: `mal_slot` и `cp_slot` на `bfdb`, `mal_dev_slot`, `mal_test_slot`, `cp_dev_slot`, `cp_test_slot` локально и в CI. Создаёт миграция `0002_slot.nTx.sql` (ADR-019): только если слота нет, существующий не трогает.
3. Публикация - все таблицы схемы `app` плюс `public.cdc_heartbeat`, форма `FOR TABLE`; схемы `debezium` и `migrations` не входят. Её пересобирает `repeatable/publication.sql` на каждом прогоне миграций.
4. `REPLICA IDENTITY FULL` на всех таблицах `app`, кроме `deo` (у неё - первичный ключ); ставит тот же повторяемый шаг, только где отличается.

### Объекты в базе
5. `app.deo`: `seq bigserial` PK; `event_id uuid NOT NULL UNIQUE`; `aggregate_type text`, `aggregate_id uuid`, `subject text`, `version bigint`, `schema_version integer`, `payload jsonb`, `occurred_at timestamptz` (задаёт код), `correlation_id uuid` (вне запроса `record` создаёт новый) - все `NOT NULL`; `causation_id uuid`, `user_id uuid` - `NULL`. Других индексов нет.
6. У `deo.subject` - `CHECK (subject ~ '^[A-Z][A-Z0-9_]*\.(CREATED|UPDATED|DELETED)\.[A-Z][A-Z0-9_]*$')` (формат - ADR-020).
7. `deo` только дописывается: код только вставляет, правами базы это не закреплено (ADR-018). Уборка старых строк - новое решение.
8. `public.cdc_heartbeat`: `id smallint PRIMARY KEY CHECK (id = 1)`, `ts timestamptz NOT NULL`; миграция вставляет строку `id = 1`.
9. `debezium.debezium_offsets` - по DDL Debezium (`JdbcOffsetBackingStore`), схема `debezium` - миграцией. Debezium подключается с `currentSchema=debezium` и именем без схемы - и ничего не создаёт.

### Debezium Server
10. Один файл настроек `deploy/debezium/application.properties` для кластера и `compose.yaml`; отличия среды и базы - переменные `DEBEZIUM_SOURCE_*`: подключение, слот, `DEBEZIUM_SOURCE_TOPIC_PREFIX` (`<база>`), `DEBEZIUM_SOURCE_TOPIC_HEARTBEAT_PREFIX` (`<база>.debezium`).
11. Коннектор PostgreSQL, `plugin.name=pgoutput`, `publication.autocreate.mode=disabled`, `snapshot.mode=no_data`; списка таблиц нет - читает всё, что в публикации.
12. Вход - `doadmin` (ADR-018), соединение прямое на 25060, не через пул; пароль - SealedSecret на релиз: `deploy/debezium/secrets/debezium-mal.yaml`, `debezium-cp.yaml` (ADR-028); `verify-full` по CA из значений чарта.
13. Выход - sink `nats-jetstream`, `create-stream=false`: стримы существуют до запуска (ADR-022).
14. Чарт `deploy/debezium` (0.2.0), релиз на базу: Application `deploy/argocd/debezium-mal.yaml` и `debezium-cp.yaml`, значения `values-mal.yaml`, `values-cp.yaml` (`database.name`, `topicPrefix`), namespace `bf`; имена объектов = имя релиза; метки `app.kubernetes.io/name=debezium` (ADR-022 п. 13) и `app.kubernetes.io/instance=<релиз>`; у каждого `replicas: 1`, больше одной чарт не рисует, стратегия `Recreate`; хеши настроек и секрета в аннотациях перезапускают под.
15. Образ `quay.io/debezium/server` по дайджесту (ADR-006), сейчас `3.7.0.Final`; `ENABLE_DEBEZIUM_SCRIPTING=true` (маршрутизатор outbox с 3.7 в `lib_opt`).

### Стримы и маршрут
16. `MAL` и `CP` - доменные события из `deo` своей базы; subject - список агрегатов (`ORDER.>`, ...) в `deploy/nats-streams/streams/<стрим>.json`, агрегат добавляется вместе с первым событием: `CP` - `CUSTOMER.>` (specs/customer-access), `SPOT.>` (specs/spot-lifecycle); событие без своего subject Debezium не отправит и встанет на нём, доставка всей базы остановится; `MAL` - пока заглушка `MAL`. Агрегаты двух продуктов не делят subject (стримы не делят subject) - префикс решается с первым событием. `MAL_CDC` - `mal.>`, `CP_CDC` - `cp.>`: префикс топика Debezium - имя базы. Лимиты (`deploy/nats-streams/streams/*.json`): `MAL`, `CP` - 3 GiB и 7 дней; `MAL_CDC`, `CP_CDC` - 1 GiB и 3 дня; вместе 8 GiB на томе NATS 10Gi (ADR-022 п. 1).
17. `EventRouter` только для `<база>.app.deo` (предикат `TopicNameMatches`, шаблон `[a-z][a-z0-9_]*\.app\.deo` - один файл на обе базы): subject из колонки `subject`, `payload` раскрывается, ключ - `aggregate_id`, `event_id` - заголовок `Nats-Msg-Id` (строка JSON в кавычках, консьюмер их снимает).
18. Удаления строк `deo` маршрутизатор отбрасывает, изменения пишет в лог предупреждением; в CDC-стрим строки `deo` не идут.
19. Остальные таблицы - в `<БАЗА>_CDC` на `<база>.<схема>.<таблица>`, операция в теле; отметок транзакций и `pg_logical_emit_message` нет.
20. Heartbeat: раз в минуту `UPDATE public.cdc_heartbeat SET ts = now() WHERE id = 1` (`heartbeat.action.query`) - изменение приходит в `<БАЗА>_CDC` на `<база>.public.cdc_heartbeat`, слот движется и при пустой базе. Служебное сообщение Debezium - `<база>.debezium.<база>` (`topic.heartbeat.prefix` + `topic.prefix`), тоже в `<БАЗА>_CDC`.

### Алерты и проверка
21. WAL каждого слота: предупреждение больше 5 GiB, критичный больше 15 GiB - `bfdb-slot-wal-warning-<база>`, `bfdb-slot-wal-critical-<база>` по `pg_replication_slots_pg_wal_lsn_diff` для `mal_slot` и `cp_slot` (`postgres_exporter`, ADR-017); правила - `deploy/monitoring/grafana-values.yaml`.
22. Тишина CDC: `cdc-heartbeat-stale-<база>` на каждый из `MAL_CDC` и `CP_CDC` - номер последнего сообщения стрима не менялся 5 минут (`nats_stream_last_seq`); нет данных - тоже алерт.
23. Отставание потребителя стрима - порог с владельцем, когда появится первый потребитель.
24. Debezium остановлен (`replicas: 0`) - слот копит WAL; на критичном алерте - поднять Debezium или владелец удаляет слот вручную и создаёт заново оператором `0002_slot.nTx.sql` (runbook); изменения между ними теряются.
25. Доставка проверяется в CI на тестовых базах (`pnpm cdc:test:malbe` на `mal_test`, `pnpm cdc:test:cpbe` на `cp_test`): изменение таблицы доходит до `<БАЗА>_CDC`, строка `deo` - до своего стрима с subject и `Nats-Msg-Id`; в кластере - постоянный heartbeat (п. 22).

## Consequences
- Плюс: события сразу после коммита; один механизм на outbox и CDC; коннектору не нужны DDL и том.
- Плюс: `MAL` и `CP` без служебного; новая таблица `app` попадает в CDC-стрим своей базы сама; heartbeat постоянно проверяет цепочку.
- Минус: слот держит WAL без предела - остановленный Debezium заполняет диск `bfdb`; одна реплика - простой копит WAL; слотов и Debezium два - вдвое мест, где это случится.
- Минус: брошенный слот (так было с `bf_slot` при переходе на `mal` и `cp`) держит WAL так же - его удаляет владелец (runbook `bfdb-postgres.md`, «Миграции, слот и публикация»).
- Минус: новый агрегат - правка subject стрима своего продукта (`MAL` или `CP`), иначе публикация его события падает.
- Минус: `FULL` пишет в WAL всю старую строку на каждое изменение и удаление; `deo` растёт без уборки.

## Confirmation
- `pnpm cdc:test:malbe`, `pnpm cdc:test:cpbe` (`apps/malbe/test-cdc/delivery.test.ts`, `apps/cpbe/test-cdc/delivery.test.ts`, шаг `CDC delivery` в `.github/workflows/ci.yml`) на `mal_test` и `cp_test` под `doadmin`: строка `deo` - в стрим на свой subject с `Nats-Msg-Id`; изменение таблицы - в `<БАЗА>_CDC` на `<база>.app.<таблица>`; `deo` в CDC-стриме нет.
- `pnpm charts:test` (`scripts/charts.test.ts`, чарт `debezium`): `Recreate`, одна реплика, `doadmin` с `verify-full`, `<база>_slot`, маршрут outbox, тот же файл в compose.
- Алерты - `deploy/monitoring/grafana-values.yaml`; алерт тишины проверен остановкой Debezium 2026-12-04 на старом стриме `CDC` (runbook `bfdb-postgres.md`); на `MAL_CDC` и `CP_CDC` - после перехода.

## Revisit when
- Failover теряет слот, или слот хоть раз заполнил диск базы; поведение при потерянной `off`-транзакции (ADR-018) не проверено.
- Нужна уборка `deo` или её размер подходит к 10% диска базы.
- Debezium не успевает за записью, или одному слоту нужны два независимых потребителя (тогда Operator).
- База уходит с DO, DO меняет логическую репликацию или даёт суперпользователя (`FOR TABLES IN SCHEMA`).

## Related
- ADR-017, ADR-018, ADR-019, ADR-020, ADR-022, ADR-028, ADR-029; `docs/runbooks/bfdb-postgres.md`, `docs/runbooks/malinina-kubernetes.md`.
