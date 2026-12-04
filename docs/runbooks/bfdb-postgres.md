# Runbook: bfdb (DO Managed Postgres)

Serves: владелец-оператор и агент, действующий за него. Снимок состояния на 2026-11-11 - чтобы кластер можно было
сверить и восстановить (ADR-023, backlog RUNBOOK-1).

Источники: `doctl databases get | configuration get | user list | db list | pool list | firewalls list | replica list |
backups` (только чтение) и SELECT-запросы к `pg_catalog` через подключение WebStorm (под `doadmin`, без записи).

## Снимок

| Что | Значение |
|---|---|
| Кластер | `bfdb`, id `f74f65e6-0691-4550-bdad-a9fa5e108bc1`, создан 2026-11-06 |
| Тариф | `db-s-2vcpu-4gb`, диск 61440 MiB, 1 узел, регион `tor1` |
| Версия | PostgreSQL 18.6, x86_64, `server_encoding=UTF8`, `TimeZone=UTC`, `en_US.UTF-8`, провайдер локали libc, контрольные суммы данных включены |
| Подключение | порт 25060 (прямое, без пула), SSL включён, `listen_addresses=*`; приватный хост `private-bfdb-...`, VPC `default-tor1` (10.118.0.0/20) |
| Базы | `bf` (приложение, с 2026-11-17; владелец `migrator`, после перехода на один логин - `doadmin`) и `defaultdb` (владелец `doadmin`, 8,5 МБ, приложением не используется); служебная `_dodb` |
| Таблицы пользователя | 0: схема приложения ещё не применялась |
| Расширения | установлены `plpgsql`, `aiven_extras 1.1.22` (схема `aiven_extras`, владелец `postgres`); доступны ещё 73 (`pgcrypto`, `pg_trgm`, `uuid-ossp`, `vector`, `pg_stat_statements`, `pg_cron`, `postgis`, `timescaledb` и др.) |
| Пулы, реплики | нет |
| Доверенные источники | `k8s` (кластер `malinina`) и один `ip_addr` (адрес владельца); задаются командой `doctl databases firewalls replace`, правило адреса обновляет скрипт ниже |
| Бэкапы | ежедневно в 18:01 UTC (`backup_hour=18`), на 2026-11-10 - 6 копий; срок хранения и PITR не проверены |
| Окно обслуживания | суббота 08:49:31 UTC, `pending=true` (есть ожидающее обслуживание, содержимое неизвестно) |
| Аптайм | с 2026-11-06 |

### Роли

| Роль | Суперпользователь | Прочее |
|---|---|---|
| `doadmin` (мы) | нет | LOGIN, CREATEROLE, CREATEDB, REPLICATION, BYPASSRLS; член `doadmin_group` -> `_doadmin_managed` -> `_doadmin_auditing`, `pg_create_subscription`, `pg_read_all_stats`, `pg_signal_autovacuum_worker`, `pg_signal_backend`, `pg_stat_scan_tables`. Единственный логин всех клиентов: Job миграций, backend, кроны, консюмеры, Debezium, `postgres_exporter` (ADR-018) |
| `migrator`, `app`, `monitor` | нет | пользователи DO, созданные 2026-11-17..18 под модель ролей; удаляет владелец (раздел «Переход на один логин») |
| `postgres`, `_dodb` | да | управляющие роли DO |
| `_dodb_repl`, `_dodb_rewind`, `_doadmin_monitor` | нет | репликация, перемотка, мониторинг DO |

### Параметры сервера (источник - файл конфигурации DO)

| Группа | Параметры |
|---|---|
| Репликация и WAL | `wal_level=logical`, `max_replication_slots=20`, `max_wal_senders=20`, `max_slot_wal_keep_size=-1` (без предела), `wal_keep_size=2920MB`, `max_wal_size=2921MB`, `checkpoint_timeout=900s`, `wal_sender_timeout=60000ms`, `wal_compression=off`, `archive_mode=off` |
| Надёжность записи | `synchronous_commit=off`, `fsync=on`, `full_page_writes=on`, `wal_writer_delay=200ms` (окно потери при `off` - до 600 мс) |
| Память | `shared_buffers=780MB`, `effective_cache_size=2341MB`, `work_mem=4MB`, `maintenance_work_mem=266MB` |
| Диск и планировщик | `random_page_cost=1`, `effective_io_concurrency=13`, `io_method=worker`, `jit=on` |
| Соединения и таймауты | `max_connections=100`, `superuser_reserved_connections=3`, `statement_timeout=0`, `lock_timeout=0`, `idle_in_transaction_session_timeout=24h` |
| Журнал | `log_min_duration_statement=1000ms`, `password_encryption=scram-sha-256` |
| Пулер (параметры кластера) | `pgbouncer` не используется; `timescaledb`, `stat_monitor_enable=false` |

Служебный слот `pghoard_local` (physical, активен) - бэкапы DO; слотов и публикаций Debezium ещё нет.

## Что видно и требует решения

| # | Находка | Почему важно | Куда |
|---|---|---|---|
| 1 | Доверенные источники были пусты (доступ с любого адреса); исправлено 2026-11-11: остались кластер `malinina` (`k8s`) и адрес владельца (`ip_addr`) | пароль и SSL больше не единственная защита; домашний адрес динамический, при его смене доступ с ноутбука пропадает, пока правило не обновлено (скрипт ниже) | DBSEC-1 закрыт |
| 2 | `synchronous_commit=off` | после сбоя узла последние подтверждённые транзакции (порядка сотен миллисекунд) могут пропасть: команда ответила «успех», а строки с outbox нет (ADR-020). Целостность агрегата и outbox сохраняется: они в одной транзакции | решено: ADR-018 (критичные команды включают `on` через `SET LOCAL`); на DO работает, раздел «Проверка `SET LOCAL synchronous_commit`» |
| 3 | `max_slot_wal_keep_size=-1` при диске 60 ГБ | остановленный Debezium копит WAL без предела до заполнения диска (ADR-021) | CDC-3 |
| 4 | Один узел, без реплики | сбой или обслуживание узла - простой; слот Debezium при пересоздании узла может потеряться (ADR-021: поведение при failover отложено) | ADR-021 |
| 5 | `aiven_extras` установлено | это способ DO давать не-суперпользователю операции с публикациями и подписками; локально расширения нет, поэтому SQL, который его вызывает, локально не заработает | CDC-1 PR2: публикация формы `FOR TABLE` (ADR-021 п. 3) расширения не требует; сможет ли `doadmin` выполнить `CREATE PUBLICATION ... FOR TABLE` на DO, не проверено, доказывает Job (DEPLOY-2) |
| 6 | Ожидающее обслуживание (`pending=true`) | в окно субботы возможен рестарт узла | проверка владельца (RUNBOOK-2), «Не проверено» |
| 7 | В кластере база `defaultdb`, локально `bf_dev` | имя базы в строке подключения расходится; на поведение не влияет | ADR-029; приложение будет в отдельной базе `bf`, `defaultdb` не используется (ADR-018) |
| 8 | Приложение и миграции возможны только под `doadmin` (CREATEROLE, REPLICATION, BYPASSRLS) | утечка секрета приложения давала бы роли, репликацию и обход RLS | решено: ADR-018 (2026-12-03) - один логин `doadmin` для всего, риск принят владельцем; SSL `verify-full`; база `bf` создана 2026-11-17 |

## Проверка `SET LOCAL synchronous_commit` (2026-11-17)

Выполнил владелец под `doadmin` в базе `defaultdb` (WebStorm), PostgreSQL 18.6; одна транзакция с `ROLLBACK`, без записи (ADR-018 п. 24, backlog DBSEC-5).

| Шаг | Результат |
|---|---|
| `BEGIN; SHOW synchronous_commit;` | `off` - значение кластера |
| `SET LOCAL synchronous_commit = on; SHOW synchronous_commit;` | `on` - `doadmin` может включить режим на свою транзакцию |
| `ROLLBACK; SHOW synchronous_commit;` | `off` - на соединение не просочилось |
| `SHOW wal_writer_delay;` | `200ms` - значение по умолчанию, окно потери при `off` до 3 x 200 мс |

Вывод: ADR-018 п. 21 работает на DO как записано; новая запись не нужна. Повторить, если DO сменит версию или параметры кластера.

## Проверки ролей и SSL (2026-11-17)

Выполнил владелец под `doadmin` в `defaultdb` и через `doctl`, только чтение (ADR-018 п. 8, 9, backlog DBSEC-7).

| Проверка | Результат | Вывод |
|---|---|---|
| `SHOW ssl` | `on` | |
| `SHOW ssl_min_protocol_version` | `permission denied`: нужна роль `pg_read_all_settings`, у `doadmin` её нет | значение сервера неизвестно |
| `doctl databases configuration get ... --engine pg`, параметры SSL | нет ни одного | DO не даёт менять версию TLS: ADR-018 п. 9, ветка «принятый риск» - клиент требует не ниже TLSv1.2 (минимум Node по умолчанию), сервер при настройке DO, доступ ограничен доверенными источниками |
| `pg_stat_ssl` текущего подключения | `TLSv1.3`, `TLS_AES_256_GCM_SHA384` | |
| ACL схемы `public` | владелец `pg_database_owner`, `{pg_database_owner=UC/pg_database_owner,=U/pg_database_owner}` | у PUBLIC только USAGE (умолчание PostgreSQL 15+) |
| `has_schema_privilege('public', 'public', 'CREATE')` | `false` | у PUBLIC нет CREATE на `public`: снимать нечего |
| `pg_default_acl` | 0 строк | |
| Роли (`pg_roles`, без `pg_*`) | `postgres`, `doadmin`, `doadmin_group`, `_doadmin_managed`, `_doadmin_auditing`, `_doadmin_monitor`, `_dodb`, `_dodb_repl`, `_dodb_rewind`; `migrator` и `app` нет | до их создания (раздел ниже) |
| Базы (`pg_database`) | `defaultdb` (владелец `doadmin`, ACL `{=Tc/doadmin,doadmin=CTc/doadmin,_doadmin_monitor=Tc/doadmin}`), `_dodb`, `template0`, `template1` | у PUBLIC `CONNECT` и `TEMP` - умолчание новой базы |
| `doctl databases user list` | только `doadmin` (`primary`) | |
| Сертификат сервера (`openssl s_client -starttls postgres` на публичный хост) | субъект `CN=bfdb-1`, издатель `<uuid> Project CA` (CA проекта DO), действует до 2029-02-03; в SAN есть `private-bfdb-do-user-48015624-0.i.db.ondigitalocean.com`, публичный хост, `*.i.db.ondigitalocean.com` и `10.118.0.6` | приватный хост покрыт: production подключается с `DB_SSL_MODE=verify-full` (ADR-018 п. 8), CA - `doctl databases get-ca` (DEPLOY-2) |

## Роли и база `bf` (2026-11-17), до перехода на один логин

Состояние, которое снимает раздел «Переход на один логин». Выполнил владелец скриптом с ноутбука: `doctl databases db create <id> bf`, `doctl databases user create <id> migrator` и `... app` (пароль из ответа API сразу в файл, на экран не выводился), затем `psql` по публичному хосту с `sslmode=require`: SQL ролей и прав под `doadmin` и под `migrator`, оба с `ON_ERROR_STOP`. Файлы удалены из репозитория (история git).

| Что | Результат |
|---|---|
| Владелец `bf` | `NOTICE: bf is now owned by migrator` (у `doadmin` есть право действовать за `migrator`) |
| База `bf` | владелец `migrator`, ACL `{migrator=CTc/migrator,app=c/migrator,doadmin=c/migrator}`: у PUBLIC ничего, `app` и `doadmin` только CONNECT |
| `migrator`, `app` | LOGIN; `rolsuper`, `rolcreaterole`, `rolcreatedb`, `rolreplication`, `rolbypassrls` - все `f` |
| Схема `app` | владелец `migrator`, ACL `{migrator=UC/migrator,app=U/migrator}`; `public` без изменений |
| Права по умолчанию `migrator` в `app` | таблицы `{app=arwd/migrator}`, sequences `{app=rU/migrator}` |
| `search_path` | `ALTER ROLE migrator IN DATABASE bf SET search_path = app` |
| `doctl databases user list` | сразу после создания - только `app` и `doadmin`; через несколько минут - `app`, `doadmin`, `migrator`: API догоняет с задержкой |

## Переход на один логин (2026-12-03)

Решение - ADR-018 (владелец 2026-12-03). Выполняет владелец, агент в `bfdb` не пишет (красный флаг 1). Порядок: после слияния PR, который переводит экспортёр на `doadmin` (ADR-017 п. 14), и после того, как экспортёр снова поднялся (`pg_up` = 1). Шаги проверены на контейнере PostgreSQL 18.6, воспроизводящем состояние `bfdb`; `DROP OWNED BY migrator, app, monitor` одной командой падает с `could not find tuple for default ACL`, поэтому по одной роли на команду.

1. SQL под `doadmin`:

   ```sql
   -- под doadmin в базе bf
   REASSIGN OWNED BY migrator TO doadmin;
   ALTER DEFAULT PRIVILEGES FOR ROLE migrator IN SCHEMA app REVOKE ALL ON TABLES FROM app;
   ALTER DEFAULT PRIVILEGES FOR ROLE migrator IN SCHEMA app REVOKE ALL ON SEQUENCES FROM app;
   DROP OWNED BY migrator;
   DROP OWNED BY app;
   DROP OWNED BY monitor;
   -- под doadmin в базе defaultdb
   DROP OWNED BY migrator;
   DROP OWNED BY app;
   DROP OWNED BY monitor;
   ```

2. Пользователи DO: `doctl databases user delete f74f65e6-0691-4550-bdad-a9fa5e108bc1 migrator`, то же для `app` и `monitor`.
3. Файл: `rm apps/backend/.env.migrator.production`.
4. Проверка (только чтение, под `doadmin` в `bf`):

   | Запрос | Ожидается |
   |---|---|
   | `select datname, datdba::regrole, datacl from pg_database where datname='bf'` | владелец `doadmin`, ACL `{doadmin=CTc/doadmin}` |
   | `select nspowner::regrole, nspacl from pg_namespace where nspname='app'` | `doadmin` |
   | `select count(*) from pg_default_acl` | 0 |
   | `select rolname from pg_roles where rolname in ('migrator','app','monitor')` | 0 строк |

**Выполнено 2026-12-04.** SQL шага 1 не выполнился: URI из `doctl databases connection` не прошёл проверку пароля. Шаг 2 удалил всех трёх пользователей. DO при удалении сам передал их объекты `doadmin`. Проверка шага 4 под `doadmin`: владелец `bf` - `doadmin`, ACL `{doadmin=CTc/doadmin}`; схема `app` - `doadmin`, `{doadmin=UC/doadmin}`; `public` - `pg_database_owner`, то есть владелец базы; `pg_default_acl` - 0; ролей `migrator`, `app`, `monitor` нет. Файл `apps/backend/.env.migrator.production` удалён.

**Первый выкат миграций 2026-12-04 (DEPLOY-2)**, проверка чтением под `doadmin`: в `migrations.history` три файла (`0000`, `0001`, `0002_slot.nTx`); публикация `bf_slot` (не `ALL TABLES`) держит `app.deo` и `public.cdc_heartbeat`; слот `bf_slot` (`pgoutput`) неактивен до включения Debezium (CDC-3); таблицы `app.deo`, `public.cdc_heartbeat`, `debezium.debezium_offsets`. Экспортёр видит слот (`pg_replication_slots_pg_wal_lsn_diff{slot_name="bf_slot"}`).

Подключение для ручных запросов - функция `db_env` владельца: пароль из связки ключей macOS, переменные `DB_*` только у одной команды. `doctl databases connection` для этого не годится.

Секрет БД после перехода - один: `apps/backend/.env.production` (семь полей `DB_*`, ADR-018: приватный хост, порт 25060, `bf`, схема `app`, `verify-full`, `doadmin`), права файла 600, в `.gitignore`; его читают backend и Job миграций (`pnpm secrets:seal`, ADR-028). Пароль `doadmin` - из API (раздел ниже). `CONNECTION LIMIT` не задаётся (ADR-018 п. 7).

## Метрики: логин `doadmin` и эндпоинт DO (ADR-017, 2026-11-18)

Что собирается и куда смотреть - ADR-017 и дашборд «Postgres» в Grafana. Здесь - что сделано руками и как это повторить.

| Что | Состояние |
|---|---|
| Логин экспортёра | `doadmin` (ADR-018, ADR-017 п. 14), база `bf`, `verify-full`, CA - ConfigMap `bfdb-ca`; статистика через `pg_read_all_stats` и `pg_stat_scan_tables` (членство DO) |
| Чего нет без `pg_read_all_settings` | параметры, видимые только суперпользователю (`max_connections` виден всем), и функции `pgstattuple`; экспортёр по умолчанию их не использует |
| Эндпоинт метрик DO | `https://bfdb-do-user-48015624-0.i.db.ondigitalocean.com:9273/metrics` (публичный хост из `metrics_endpoints`), базовая аутентификация, CA проекта; из пода кластера без пароля - `401` за 0.06 с, то есть правило `k8s` в доверенных источниках пускает и на этот порт |
| Слот репликации до CDC | `pghoard_local`, активный, держит сотни байт WAL: агент бэкапов DigitalOcean (pghoard). «WAL в слотах» на дашборде Postgres считает и его; алерт на WAL Debezium фильтрует по `slot_name` |
| Сервер базы (эндпоинт DO, 2026-11-18) | CPU около 25-37% на пустой базе (служебные процессы DO), память 30% от 3.8 ГиБ, том данных `/var/lib/pgsql` - 3.0 из 57 ГиБ (5.2%), load 0.5-0.7 на 2 vCPU |
| CA проекта | `CN=3c2fc18c-71f4-4f2f-8987-b43a7ddfa6b7 Project CA`, до 2036-11-03, ConfigMap `bfdb-ca` (`deploy/monitoring/bfdb/bfdb-ca.yaml`) |
| Секрет | SealedSecret `bfdb-monitoring` (`deploy/monitoring/bfdb/bfdb-monitoring.yaml`): `DATA_SOURCE_PASS` (пароль `doadmin`), `DO_METRICS_USERNAME`, `DO_METRICS_PASSWORD`; исходник - `deploy/monitoring/.env.bfdb-monitoring.production` на ноутбуке владельца, в git не попадает |

### Как собрать файл секрета заново (смена пароля, потерянный файл)

`doctl` маскирует пароли (`********`) даже в `-o json`, поэтому значения берутся из API тем же токеном, что у `doctl`. Ни одно значение не выводится на экран; одна команда, потому что каждая `!`-команда агента - новая оболочка:

```
F=deploy/monitoring/.env.bfdb-monitoring.production; T=$(awk '/^access-token:/{print $2}' "$HOME/Library/Application Support/doctl/config.yaml"); P=$(curl -s -H "Authorization: Bearer $T" https://api.digitalocean.com/v2/databases/f74f65e6-0691-4550-bdad-a9fa5e108bc1/users/doadmin | jq -r .user.password); C=$(curl -s -H "Authorization: Bearer $T" https://api.digitalocean.com/v2/databases/metrics/credentials); printf 'DATA_SOURCE_PASS=%s\nDO_METRICS_USERNAME=%s\nDO_METRICS_PASSWORD=%s\n' "$P" "$(printf '%s' "$C" | jq -r .credentials.basic_auth_username)" "$(printf '%s' "$C" | jq -r .credentials.basic_auth_password)" > $F; chmod 600 $F
awk -F= '{v=substr($0,length($1)+2); print $1, "length", length(v), (v=="null"||v=="" ? "BAD" : "ok")}' $F
node scripts/seal-secret.ts --env $F --name bfdb-monitoring --namespace monitoring --out deploy/monitoring/bfdb/bfdb-monitoring.yaml
```

Новый пароль `doadmin` - `POST /v2/databases/<cluster>/users/doadmin/reset_auth` (ответ содержит пароль), затем команды выше и перезапечатать `apps/backend/.env.production` (`pnpm secrets:seal`): пароль один на всех клиентов (ADR-018 п. 6). Логин эндпоинта общий на аккаунт DO (путь API без кластера): его смена (`PUT /v2/databases/metrics/credentials`) требует того же. После коммита под экспортёра и под Prometheus перечитывают секрет только при перезапуске: `kubectl -n monitoring rollout restart deploy/postgres-exporter deploy/prometheus-server`.

CA: `curl -s -H "Authorization: Bearer $T" https://api.digitalocean.com/v2/databases/<cluster>/ca | jq -r .ca.certificate | base64 -D` (macOS; `doctl databases get-ca` отдаёт другой формат), проверка - `openssl x509 -noout -subject -enddate`.

Подключение `doadmin` для ручных проверок (чтение) без ручного ввода пароля: `U=$(curl -s -H "Authorization: Bearer $T" https://api.digitalocean.com/v2/databases/<cluster> | jq -r .database.connection.uri | sed 's#/defaultdb?#/bf?#'); psql "$U" -v ON_ERROR_STOP=1 -f <файл>` (публичный хост, адрес ноутбука должен быть доверенным источником).

## Миграции, слот и публикация (ADR-019, ADR-021)

| Что | Где |
|---|---|
| Раннер | `apps/backend/scripts/migrate.ts`, его запускает Job миграций при деплое (DEPLOY-2); история - `migrations.history` |
| Таблицы CDC | `app.deo`, `public.cdc_heartbeat` (строка `id = 1`), `debezium.debezium_offsets` |
| Слот | `bf_slot` (`pgoutput`), миграция `0002_slot.nTx.sql`; локально `bf_dev_slot`, в CI `bf_test_slot` |
| Публикация | `bf_slot`: все таблицы `app` и `public.cdc_heartbeat`; её приводит к цели `migrations/repeatable/publication.sql` на каждом прогоне |
| Алерты | «Слот bf_slot держит больше 5 ГБ WAL» (warning) и «... больше 15 ГБ WAL» (critical), метрика `pg_replication_slots_pg_wal_lsn_diff` |

Проверка чтением под `doadmin` в `bf`: `select slot_name, active, pg_size_pretty(pg_wal_lsn_diff(pg_current_wal_lsn(), confirmed_flush_lsn)) from pg_replication_slots;`, `select * from pg_publication_tables;`, `select name, applied_at from migrations.history order by applied_at;`.

Слот держит WAL без предела, пока Debezium не подтвердил позицию. Если Debezium долго не поднимается, а диск подходит к концу, владелец удаляет слот: `select pg_drop_replication_slot('bf_slot');`. CDC теряет позицию: изменения между удалением и новым слотом не доставляются. Миграция слота уже в истории и сама его не вернёт; новый слот владелец создаёт тем же оператором, что в `0002_slot.nTx.sql`.

## Debezium Server (ADR-021, CDC-2)

| Что | Где |
|---|---|
| Настройки | `deploy/debezium/application.properties`, один файл для кластера и `compose.yaml`; отличия среды - переменные `DEBEZIUM_SOURCE_*` |
| Кластер | чарт `deploy/debezium` (Application `debezium`, namespace `bf`, метка `app.kubernetes.io/name=debezium`), образ `quay.io/debezium/server:3.7.0.Final` по дайджесту |
| Секрет | `deploy/debezium/secret.yaml` (SealedSecret `debezium`): пароль `doadmin` под двумя ключами, см. команду ниже |
| Включение | `replicas: 1` в `deploy/debezium/values.yaml` с 2026-12-04 (CDC-3); `0` останавливает Debezium, слот тогда копит WAL. Доставку сторожит алерт `cdc-heartbeat-stale`: последний номер потока `CDC` не менялся 5 минут (`changes(nats_stream_last_seq{stream_name="CDC"}[5m])`, источник выбран владельцем 2026-12-04); WAL слота - алерты 5 и 15 ГБ |
| Проверено 2026-12-04 (CDC-3) | Debezium `Ready` через ~80 с после синка, без рестартов и `ERROR` в логах; слот `bf_slot` активен (`pg_replication_slots_active` = 1); в `CDC` приходят `bf.public.cdc_heartbeat` и служебный `bf.debezium.bf` раз в минуту. Остановка: автосинк `debezium` снят, `kubectl -n bf scale deploy/debezium --replicas=0` в 09:17:34 UTC; выражение алерта упало до 0 к 09:22, Grafana отправляет `cdc-heartbeat-stale` в уведомитель с 09:23; после возврата автосинка Debezium поднялся и heartbeat пошёл снова. WAL-алерты: выражение видит слот с живым Debezium, порог 5 ГБ не достигался - срабатывание не проверялось. Не проверено: поведение слота при потерянной `off`-транзакции (ADR-018 п. 24) |

Секрет (владелец; агенту запись файла с паролем не разрешена): файл `deploy/debezium/.env.production` (игнорируется git) с двумя строками `DEBEZIUM_SOURCE_DATABASE_PASSWORD=<пароль doadmin>` и `DEBEZIUM_SOURCE_OFFSET_STORAGE_JDBC_CONNECTION_PASSWORD=<тот же пароль>`, затем `node scripts/seal-secret.ts --env deploy/debezium/.env.production --name debezium --namespace bf --out deploy/debezium/secret.yaml`; `secret.yaml` коммитится, `.env.production` - нет.

Доставку проверяет `pnpm cdc:test` в каждом прогоне CI (TEST-5). Проверено локально 2026-12-04 (`pnpm local:cdc`, `bf_dev`, Debezium 3.7.0.Final):
- строка `app.deo` приходит в `BF` на subject из колонки `subject` (`ORDER.CREATED.PLACED`), тело - раскрытый `payload`; в `CDC` строк `deo` нет;
- изменение `public.cdc_heartbeat` приходит в `CDC` на `bf.public.cdc_heartbeat`;
- заголовок `Nats-Msg-Id` несёт `event_id` строкой JSON, в кавычках (`"4444...-4444"`): Debezium Server пишет заголовки только как JSON (`debezium.format.header` - `json` или `jsonbytearray`); NATS отбрасывает дубли по этой строке, потребитель снимает кавычки;
- служебное сообщение heartbeat Debezium идёт на `bf.debezium.bf`, а не на `bf.debezium.cdc_heartbeat` (ADR-021 п. 8, 20): имя склеивается из `topic.heartbeat.prefix` и `topic.prefix`, целиком не задаётся; оно в `bf.>`, то есть в `CDC`;
- маршрутизатор outbox с 3.7 лежит в `lib_opt` образа: нужен `ENABLE_DEBEZIUM_SCRIPTING=true`; подстановка `${routedByValue}` в файле настроек ломается о Quarkus, поэтому `route.topic.replacement=$1`;
- таблица смещений задаётся без схемы (`debezium_offsets`) при `currentSchema=debezium` в JDBC-адресе, иначе Debezium пытается создать её снова;
- если движок падает, процесс продолжает слушать порт: `/q/health/live` отдаёт 503 `DOWN`, по нему liveness-проба перезапускает под.

## Паритет с локальной средой

`compose.yaml` и `deploy/local/postgres/init/` повторяют: версию 18.6, UTF8 и `en_US.UTF-8`, `wal_level`, слоты, WAL, `synchronous_commit`, память, планировщик, таймауты и роль `doadmin` с её членством. Сверено запросами к `pg_settings` и `pg_roles` на чистом томе 2026-11-11.
Логин локально и в CI один, как на DO (ADR-029 п. 3-5, ADR-018 п. 11): init создаёт `doadmin` (LOGIN, CREATEROLE, CREATEDB, REPLICATION, BYPASSRLS, не суперпользователь, пароль `bf_local_only`), владельца `bf_dev` и `bf_test` и схемы `app` в обеих. `pnpm local:up` - `docker compose up -d --wait`; `pnpm test:e2e` (CI: `DB_USER: doadmin`), `pnpm migrations:check` и Debezium идут под `doadmin`. Init идёт на пустом томе: после правки `pnpm local:reset`.
Не повторяется: `aiven_extras` (Aiven-специфично), служебные роли DO (`_dodb*`, `_doadmin_monitor`), `pghoard`, SSL, один узел против лимитов CPU и памяти тарифа.

## Не проверено

- Поведение Debezium и слота при потерянной `off`-транзакции: мог ли консьюмер увидеть событие без состояния (ADR-018 п. 24). Debezium на `bfdb` ещё нет; проверка вместе с CDC-3.
- `shared_preload_libraries` (параметр не вернулся запросом).
- Нижняя версия TLS на сервере (`ssl_min_protocol_version`): `doadmin` не может прочитать параметр, DO его не показывает (раздел «Проверки ролей и SSL»).
- Срок хранения бэкапов и возможность PITR.
- Что содержит ожидающее обслуживание. Проверка владельца (RUNBOOK-2), только чтение: `doctl databases maintenance-window get f74f65e6-0691-4550-bdad-a9fa5e108bc1` (флаги и поля сверить с `--help`); результат записать сюда и решить, переносить ли окно.
- Лимит подключений тарифа и поведение при превышении.

## Доступ с ноутбука

`scripts/db-allow-me.sh` определяет текущий публичный адрес (`api.ipify.org`), сверяет его с правилами `doctl databases firewalls list` и, если адреса нет, выполняет `doctl databases firewalls replace` с двумя правилами: кластер и этот адрес. Остальные правила затираются. Идентификаторы берутся из переменных `BF_DB_ID` и `BF_K8S_ID` (в репозитории их нет).

- Запуск: `BF_DB_ID=<id базы> BF_K8S_ID=<id кластера> sh scripts/db-allow-me.sh [--dry-run] [--force]`; без `--force` не чаще раза в 10 минут.
- Автозапуск: строка в `~/.zshrc` вызывает скрипт в фоне при старте терминала (вне репозитория, настраивается на машине владельца).
- Журнал: `~/.cache/bf/db-allow-me.log` (пишет изменения и ошибки).
- Ограничение: адрес разрешается с любой сети, из которой открыт терминал.

## Diagnose

- Состояние кластера: `doctl databases get f74f65e6-0691-4550-bdad-a9fa5e108bc1`.
- Параметры: `doctl databases configuration get f74f65e6-0691-4550-bdad-a9fa5e108bc1 --engine pg`.
- Слоты и размер удерживаемого WAL: `select slot_name, active, wal_status, pg_size_pretty(pg_wal_lsn_diff(pg_current_wal_lsn(), restart_lsn)) from pg_replication_slots` под `doadmin`.
- Три вероятные причины недоступности, по убыванию: обслуживание или рестарт узла; закончились подключения (`max_connections=100`); диск заполнен WAL от остановленного слота.

## Rollback

Откат схемы - новая миграция (ADR-018). Откат данных - восстановление из бэкапа DO; срок хранения и PITR не проверены, до проверки на них полагаться нельзя. Потеря кластера `malinina` базу не затрагивает: нужно перенацелить правило `k8s` на новый кластер, порядок - [recovery.md](recovery.md).
