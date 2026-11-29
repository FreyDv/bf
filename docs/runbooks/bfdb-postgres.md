# Runbook: bfdb (DO Managed Postgres)

Serves: владелец-оператор и агент, действующий за него. Снимок состояния на 2026-11-11 - чтобы кластер можно было
сверить и восстановить (ADR-017, backlog RUNBOOK-1).

Источники: `doctl databases get | configuration get | user list | db list | pool list | firewalls list | replica list |
backups` (только чтение) и SELECT-запросы к `pg_catalog` через подключение WebStorm (под `doadmin`, без записи).

## Снимок

| Что | Значение |
|---|---|
| Кластер | `bfdb`, id `f74f65e6-0691-4550-bdad-a9fa5e108bc1`, создан 2026-11-06 |
| Тариф | `db-s-2vcpu-4gb`, диск 61440 MiB, 1 узел, регион `tor1` |
| Версия | PostgreSQL 18.6, x86_64, `server_encoding=UTF8`, `TimeZone=UTC`, `en_US.UTF-8`, провайдер локали libc, контрольные суммы данных включены |
| Подключение | порт 25060 (прямое, без пула), SSL включён, `listen_addresses=*`; приватный хост `private-bfdb-...`, VPC `default-tor1` (10.118.0.0/20) |
| Базы | `bf` (приложение, владелец `migrator`, с 2026-11-17) и `defaultdb` (владелец `doadmin`, 8,5 МБ, приложением не используется); служебная `_dodb` |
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
| `doadmin` (мы) | нет | LOGIN, CREATEROLE, CREATEDB, REPLICATION, BYPASSRLS; член `doadmin_group` -> `_doadmin_managed` -> `_doadmin_auditing`, `pg_create_subscription`, `pg_read_all_stats`, `pg_signal_autovacuum_worker`, `pg_signal_backend`, `pg_stat_scan_tables` |
| `migrator` | нет | только LOGIN; владелец базы `bf` и схемы `app`, выполняет миграции (ADR-053, ADR-078) |
| `app` | нет | только LOGIN; CONNECT на `bf`, USAGE на схему `app`, DML на её таблицы и sequences через права по умолчанию `migrator` |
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
| 2 | `synchronous_commit=off` | после сбоя узла последние подтверждённые транзакции (порядка сотен миллисекунд) могут пропасть: команда ответила «успех», а строки с outbox нет (ADR-025). Целостность агрегата и outbox сохраняется: они в одной транзакции | решено: ADR-044 (критичные команды включают `on` через `SET LOCAL`); на DO работает, раздел «Проверка `SET LOCAL synchronous_commit`» |
| 3 | `max_slot_wal_keep_size=-1` при диске 60 ГБ | остановленный Debezium копит WAL без предела до заполнения диска (ADR-021) | CDC-3 |
| 4 | Один узел, без реплики | сбой или обслуживание узла - простой; слот Debezium при пересоздании узла может потеряться (ADR-021: поведение при failover отложено) | ADR-021 |
| 5 | `aiven_extras` установлено | это способ DO давать не-суперпользователю операции с публикациями и подписками; локально расширения нет, поэтому SQL, который его вызывает, локально не заработает | CDC-1 PR2: публикация формы `FOR TABLE` (ADR-089 п. 2) расширения не требует; сможет ли `bf_migrator` с `SET ROLE bf` выполнить `CREATE PUBLICATION` на DO, не проверено, доказывает Job (DEPLOY-2) |
| 6 | Ожидающее обслуживание (`pending=true`) | в окно субботы возможен рестарт узла | проверка владельца (RUNBOOK-2), «Не проверено» |
| 7 | В кластере база `defaultdb`, локально `bf_dev` | имя базы в строке подключения расходится; на поведение не влияет | ADR-033; приложение будет в отдельной базе `bf`, `defaultdb` не используется (ADR-053) |
| 8 | Приложение и миграции возможны только под `doadmin` (CREATEROLE, REPLICATION, BYPASSRLS) | утечка секрета приложения давала бы роли, репликацию и обход RLS | решено: ADR-053 (`migrator`, `app`, SSL `verify-full`); роли и база созданы 2026-11-17 (раздел «Роли и база `bf`»); подключение backend - DEPLOY-2 |

## Проверка `SET LOCAL synchronous_commit` (2026-11-17)

Выполнил владелец под `doadmin` в базе `defaultdb` (WebStorm), PostgreSQL 18.6; одна транзакция с `ROLLBACK`, без записи (ADR-044 п. 6, backlog DBSEC-5).

| Шаг | Результат |
|---|---|
| `BEGIN; SHOW synchronous_commit;` | `off` - значение кластера |
| `SET LOCAL synchronous_commit = on; SHOW synchronous_commit;` | `on` - `doadmin` может включить режим на свою транзакцию |
| `ROLLBACK; SHOW synchronous_commit;` | `off` - на соединение не просочилось |
| `SHOW wal_writer_delay;` | `200ms` - значение по умолчанию, окно потери при `off` до 3 x 200 мс |

Вывод: ADR-044 п. 2 работает на DO как записано; новая запись не нужна. Повторить, если DO сменит версию или параметры кластера.

## Проверки ролей и SSL (2026-11-17)

Выполнил владелец под `doadmin` в `defaultdb` и через `doctl`, только чтение (ADR-053 п. 5 и 6, backlog DBSEC-7).

| Проверка | Результат | Вывод |
|---|---|---|
| `SHOW ssl` | `on` | |
| `SHOW ssl_min_protocol_version` | `permission denied`: нужна роль `pg_read_all_settings`, у `doadmin` её нет | значение сервера неизвестно |
| `doctl databases configuration get ... --engine pg`, параметры SSL | нет ни одного | DO не даёт менять версию TLS: ADR-053 п. 6, ветка «принятый риск» - клиент требует не ниже TLSv1.2 (минимум Node по умолчанию), сервер при настройке DO, доступ ограничен доверенными источниками |
| `pg_stat_ssl` текущего подключения | `TLSv1.3`, `TLS_AES_256_GCM_SHA384` | |
| ACL схемы `public` | владелец `pg_database_owner`, `{pg_database_owner=UC/pg_database_owner,=U/pg_database_owner}` | у PUBLIC только USAGE (умолчание PostgreSQL 15+) |
| `has_schema_privilege('public', 'public', 'CREATE')` | `false` | `REVOKE CREATE ON SCHEMA public FROM PUBLIC` (раньше `database/roles/01-as-doadmin.sql`, теперь `database/bootstrap/03-database-and-schemas.sql`) ничего не меняет, но остаётся на случай другой базы |
| `pg_default_acl` | 0 строк | |
| Роли (`pg_roles`, без `pg_*`) | `postgres`, `doadmin`, `doadmin_group`, `_doadmin_managed`, `_doadmin_auditing`, `_doadmin_monitor`, `_dodb`, `_dodb_repl`, `_dodb_rewind`; `migrator` и `app` нет | как в снимке выше |
| Базы (`pg_database`) | `defaultdb` (владелец `doadmin`, ACL `{=Tc/doadmin,doadmin=CTc/doadmin,_doadmin_monitor=Tc/doadmin}`), `_dodb`, `template0`, `template1` | у PUBLIC `CONNECT` и `TEMP` - умолчание новой базы; для `bf` их снимает `01-as-doadmin.sql` |
| `doctl databases user list` | только `doadmin` (`primary`) | |
| Сертификат сервера (`openssl s_client -starttls postgres` на публичный хост) | субъект `CN=bfdb-1`, издатель `<uuid> Project CA` (CA проекта DO), действует до 2029-02-03; в SAN есть `private-bfdb-do-user-48015624-0.i.db.ondigitalocean.com`, публичный хост, `*.i.db.ondigitalocean.com` и `10.118.0.6` | приватный хост покрыт: production подключается с `DB_SSL_MODE=verify-full` (ADR-053 п. 5), CA - `doctl databases get-ca` (DEPLOY-2) |

## Роли и база `bf` (2026-11-17)

Состояние ниже создано файлами `database/roles/01-03`, которые заменил bootstrap (раздел «Bootstrap»; `ADR-091`, `ADR-094`); оно же - исходное состояние, которое bootstrap сводит к цели при первом запуске. Выполнил владелец скриптом с ноутбука (ADR-053 п. 4, ADR-078): `doctl databases db create <id> bf`, `doctl databases user create <id> migrator` и `... app` (пароль из ответа API сразу в файл, на экран не выводился), затем `psql` по публичному хосту с `sslmode=require`: `database/roles/01-as-doadmin.sql` под `doadmin`, `database/roles/02-as-migrator.sql` под `migrator`, оба с `ON_ERROR_STOP`.

| Что | Результат |
|---|---|
| `01-as-doadmin.sql` | `NOTICE: bf is now owned by migrator` (у `doadmin` есть право действовать за `migrator`, ветка смены владельца ADR-078) |
| База `bf` | владелец `migrator`, ACL `{migrator=CTc/migrator,app=c/migrator,doadmin=c/migrator}`: у PUBLIC ничего, `app` и `doadmin` только CONNECT |
| `migrator`, `app` | LOGIN; `rolsuper`, `rolcreaterole`, `rolcreatedb`, `rolreplication`, `rolbypassrls` - все `f` |
| `02-as-migrator.sql` | схема `app`, владелец `migrator`, ACL `{migrator=UC/migrator,app=U/migrator}`; `public` без изменений |
| Права по умолчанию `migrator` в `app` | таблицы `{app=arwd/migrator}` (SELECT, INSERT, UPDATE, DELETE), sequences `{app=rU/migrator}` (SELECT, USAGE) |
| `search_path` | `ALTER ROLE migrator IN DATABASE bf SET search_path = app` |
| `doctl databases user list` | сразу после создания - только `app` и `doadmin`; через несколько минут - `app`, `doadmin`, `migrator` (все `normal`, кроме `doadmin`): API догоняет с задержкой |

Пароли лежат только на ноутбуке владельца, в `apps/backend/.env.migrator.production` (`migrator`) и `apps/backend/.env.production` (`app`), права файла 600, оба файла в `.gitignore`; в каждом семь полей `DB_*` (ADR-061): приватный хост, порт 25060, `bf`, схема `app`, `verify-full`. Запечатываются в DEPLOY-2 вместе с CA и Job миграции: до этого backend выкатывается без базы. Если файл потерян - новый пароль `doctl databases user reset <id> <роль>`, файл пишется заново. `CONNECTION LIMIT` ролей не задан, решается в DEPLOY-2 (ADR-053 п. 9).

## Bootstrap базы: роли, владелец, схемы, пароли (ADR-091, ADR-094)

Состояние кластера этот раздел не меняет: bootstrap выполнит Job миграций при деплое (DEPLOY-2, после второго PR строки CDC-1), агент в `bfdb` не пишет (красный флаг 1). Таблицы выше описывают `bfdb` до первого запуска.

| Что | Как |
|---|---|
| Запуск | `pnpm db:bootstrap`, код `apps/backend/scripts/db/bootstrap.ts`, SQL `database/bootstrap/NN-*.sql`; под `doadmin`, отдельное соединение, каждый файл в своей транзакции, при каждом запуске, повтор ничего не меняет; сбой останавливает миграции |
| Вход | `DB_ADMIN_HOST`, `DB_ADMIN_PORT`, `DB_ADMIN_NAME`, `DB_ADMIN_SSL_MODE`, `DB_ADMIN_USER`, `DB_ADMIN_PASSWORD`, необязательный `DB_ADMIN_SSL_CA_FILE` (без схемы) |
| Пароли ролей | `bf_migrator` - `DB_PASSWORD`, `bf_backend` - `BOOTSTRAP_PASSWORD_BF_BACKEND`, `bf_debezium` - `BOOTSTRAP_PASSWORD_BF_DEBEZIUM` (пуст: роль без пароля, войти нельзя, bootstrap пишет одну строку и идёт дальше); `bf_monitor` bootstrap не трогает, его пароль задаёт DO |
| Файл 1 | отказывает с названием недостающего, если у входа нет CREATEROLE, REPLICATION или CREATEDB, или ADMIN OPTION на старой роли, которую надо переименовать |
| Файл 2 | переименования `migrator` -> `bf_migrator`, `app` -> `bf_backend`, `monitor` -> `bf_monitor` (если старая есть, а новой нет); роли `bf` NOLOGIN, `bf_migrator` и `bf_debezium` с REPLICATION, `bf_backend`, `bf_monitor`; `bf_migrator` член `bf` с SET без INHERIT; `doadmin` член `bf` с SET без INHERIT |
| Файл 3 | схема `app` и база переходят к `bf`; снимаются права по умолчанию `FOR ROLE bf_migrator`, CREATE на базе и `search_path` у `bf_migrator`; `REVOKE ALL ON DATABASE` у PUBLIC, CONNECT ролям модели и `doadmin`; схемы `app` (USAGE для `bf_backend` и `bf_debezium`, права по умолчанию `bf`) и `migrations` |
| Файл 4 | `bf_monitor`: `pg_monitor`, а при отказе - его части по одной (как `database/roles/03`) |
| Последний шаг | хеш SCRAM-SHA-256 считает Node, в базу идёт bind-параметром; одна транзакция на все роли |
| Не делает | слот, публикацию, схему `debezium`, права на объекты CDC: миграции PR2 |

Ротация пароля роли: перезапечатать секрет (`pnpm secrets:seal`, ADR-060) и выкатить; следующий запуск bootstrap ставит новый пароль. Пароль, сброшенный в панели DO, следующий деплой перезапишет.

Проверка после первого запуска (только чтение, под `doadmin`): владелец базы `bf` - `bf`; `datacl` без PUBLIC; в `pg_roles` пять ролей модели с атрибутами ADR-091 п. 1; `pg_auth_members`: `bf_migrator` и `doadmin` в `bf` с SET и без INHERIT; `pg_default_acl` только `bf` в `app`; роль `bf_monitor` держит то, что DO разрешил выдать. Результат записать сюда.

Не проверено на DO (доказывает Job в DEPLOY-2): `ALTER DATABASE ... OWNER TO bf` и `ALTER SCHEMA ... OWNER TO bf` под `doadmin`, `ALTER ROLE ... RENAME` ролей DO, итерации SCRAM (4096) в хеше, прямое соединение без пула для раннера. Если файл 1 или 3 откажет на `bfdb`, это условие «Revisit when» ADR-091 и ADR-094.

## Метрики: роль `monitor` и эндпоинт DO (ADR-086, 2026-11-18)

Что собирается и куда смотреть - ADR-086 и дашборд «Postgres» в Grafana. Здесь - что сделано руками и как это повторить.

| Что | Состояние |
|---|---|
| Роль `monitor` | создана `doctl databases user create`; `LOGIN`, без SUPERUSER, CREATEROLE, CREATEDB, REPLICATION, BYPASSRLS; `CONNECT` на `bf`; из встроенных ролей - только `pg_read_all_stats`: `pg_monitor`, `pg_read_all_settings` и `pg_stat_scan_tables` `doadmin` выдать не может (`permission denied to grant role`) |
| Чего нет без двух ролей | параметры, видимые только суперпользователю (`max_connections` виден всем), и функции `pgstattuple`; экспортёр по умолчанию их не использует |
| Эндпоинт метрик DO | `https://bfdb-do-user-48015624-0.i.db.ondigitalocean.com:9273/metrics` (публичный хост из `metrics_endpoints`), базовая аутентификация, CA проекта; из пода кластера без пароля - `401` за 0.06 с, то есть правило `k8s` в доверенных источниках пускает и на этот порт |
| Слот репликации до CDC | `pghoard_local`, активный, держит сотни байт WAL: агент бэкапов DigitalOcean (pghoard). «WAL в слотах» на дашборде Postgres считает и его; алерт на WAL Debezium (CDC-3) фильтрует по `slot_name` |
| Сервер базы (эндпоинт DO, 2026-11-18) | CPU около 25-37% на пустой базе (служебные процессы DO), память 30% от 3.8 ГиБ, том данных `/var/lib/pgsql` - 3.0 из 57 ГиБ (5.2%), load 0.5-0.7 на 2 vCPU |
| CA проекта | `CN=3c2fc18c-71f4-4f2f-8987-b43a7ddfa6b7 Project CA`, до 2036-11-03, ConfigMap `bfdb-ca` (`deploy/monitoring/bfdb/bfdb-ca.yaml`) |
| Секрет | SealedSecret `bfdb-monitoring` (`deploy/monitoring/bfdb/bfdb-monitoring.yaml`): `DATA_SOURCE_PASS`, `DO_METRICS_USERNAME`, `DO_METRICS_PASSWORD`; исходник - `deploy/monitoring/.env.bfdb-monitoring.production` на ноутбуке владельца, в git не попадает |

### Как собрать файл секрета заново (смена пароля, потерянный файл)

`doctl` маскирует пароли (`********`) даже в `-o json`, поэтому значения берутся из API тем же токеном, что у `doctl`. Ни одно значение не выводится на экран; одна команда, потому что каждая `!`-команда агента - новая оболочка:

```
F=deploy/monitoring/.env.bfdb-monitoring.production; T=$(awk '/^access-token:/{print $2}' "$HOME/Library/Application Support/doctl/config.yaml"); P=$(curl -s -H "Authorization: Bearer $T" https://api.digitalocean.com/v2/databases/f74f65e6-0691-4550-bdad-a9fa5e108bc1/users/monitor | jq -r .user.password); C=$(curl -s -H "Authorization: Bearer $T" https://api.digitalocean.com/v2/databases/metrics/credentials); printf 'DATA_SOURCE_PASS=%s\nDO_METRICS_USERNAME=%s\nDO_METRICS_PASSWORD=%s\n' "$P" "$(printf '%s' "$C" | jq -r .credentials.basic_auth_username)" "$(printf '%s' "$C" | jq -r .credentials.basic_auth_password)" > $F; chmod 600 $F
awk -F= '{v=substr($0,length($1)+2); print $1, "length", length(v), (v=="null"||v=="" ? "BAD" : "ok")}' $F
node scripts/seal-secret.ts --env $F --name bfdb-monitoring --namespace monitoring --out deploy/monitoring/bfdb/bfdb-monitoring.yaml
```

Новый пароль `monitor` - `POST /v2/databases/<cluster>/users/monitor/reset_auth` (ответ содержит пароль), затем команды выше. Логин эндпоинта общий на аккаунт DO (путь API без кластера): его смена (`PUT /v2/databases/metrics/credentials`) требует того же. После коммита под экспортёра и под Prometheus перечитывают секрет только при перезапуске: `kubectl -n monitoring rollout restart deploy/postgres-exporter deploy/prometheus-server`.

CA: `curl -s -H "Authorization: Bearer $T" https://api.digitalocean.com/v2/databases/<cluster>/ca | jq -r .ca.certificate | base64 -D` (macOS; `doctl databases get-ca` отдаёт другой формат), проверка - `openssl x509 -noout -subject -enddate`.

Подключение `doadmin` для ручных проверок (чтение) без ручного ввода пароля: `U=$(curl -s -H "Authorization: Bearer $T" https://api.digitalocean.com/v2/databases/<cluster> | jq -r .database.connection.uri | sed 's#/defaultdb?#/bf?#'); psql "$U" -v ON_ERROR_STOP=1 -f <файл>` (публичный хост, адрес ноутбука должен быть доверенным источником).

## Паритет с локальной средой

`compose.yaml` и `deploy/local/postgres/init/` повторяют: версию 18.6, UTF8 и `en_US.UTF-8`, `wal_level`, слоты, WAL, `synchronous_commit`, память, планировщик, таймауты и роль `doadmin` с её членством. Сверено запросами к `pg_settings` и `pg_roles` на чистом томе 2026-11-11.
Роли локально те же, что на DO до bootstrap, и дальше идёт тот же bootstrap (ADR-091 п. 5, ADR-094 п. 11): init создаёт `doadmin` (CREATEROLE, CREATEDB, REPLICATION), роли `migrator`, `app` и `monitor` с одним LOGIN, как DO, и `GRANT ... TO doadmin WITH ADMIN OPTION, INHERIT TRUE, SET TRUE`; `pnpm local:up` запускает `pnpm db:bootstrap` с хоста на `bf_dev` и `bf_test`, CI - ту же команду. Тесты (`pnpm test:e2e`) идут под `bf_migrator`, `@bf/test-db` действует от имени `bf` (`role=bf` в параметрах старта соединения); `pnpm migrations:check` строит ту же модель в контейнере тем же bootstrap и применяет миграции под `bf_migrator` с `role=bf` и `search_path=app`; `pnpm db:bootstrap:test` проверяет сам bootstrap, в том числе из состояния после старых `database/roles/01-03`. Init идёт на пустом томе: после правки `pnpm local:reset`.
Не повторяется: `aiven_extras` (Aiven-специфично), служебные роли DO (`_dodb*`, `_doadmin_monitor`), `pghoard`, SSL, один узел против лимитов CPU и памяти тарифа.

## Не проверено

- Поведение Debezium и слота при потерянной `off`-транзакции: мог ли консьюмер увидеть событие без состояния (ADR-044 п. 6). Debezium на `bfdb` ещё нет; проверка вместе с CDC-3.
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

Откат схемы - новая миграция (ADR-013). Откат данных - восстановление из бэкапа DO; срок хранения и PITR не проверены, до проверки на них полагаться нельзя. Потеря кластера `malinina` базу не затрагивает: нужно перенацелить правило `k8s` на новый кластер, порядок - [recovery.md](recovery.md).
