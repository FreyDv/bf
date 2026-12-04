# Runbook: bfdb (DO Managed Postgres)

Serves: владелец-оператор и агент, действующий за него. Состояние `bfdb`, где лежат его секреты и CA, процедуры.
Решения не повторяются здесь: логин, SSL, подключение, надёжность записи - ADR-018; миграции - ADR-019; слот,
публикация, Debezium - ADR-021; метрики и алерты - ADR-017 п. 13-14, 25.

Агент в `bfdb` не пишет (AGENTS.md, красный флаг 1): DML, DDL и операции со слотом выполняет владелец.

## Снимок

Параметры DO - `doctl databases get | configuration get | firewalls list | backups` и `pg_catalog` под `doadmin`
(2026-11-11); база `bf` - после первого выката миграций (2026-12-04). С 2026-12-04 целевое состояние - базы `mal` и `cp`
вместо `bf` (ADR-018 п. 4); до перехода («Переход на базы mal и cp») на сервере ещё `bf` и `bf_slot`.

| Что | Значение |
|---|---|
| Кластер | `bfdb`, id `f74f65e6-0691-4550-bdad-a9fa5e108bc1`, регион `tor1` |
| Тариф | `db-s-2vcpu-4gb`, диск 61440 MiB, 1 узел |
| Версия | PostgreSQL 18.6, `UTF8`, `en_US.UTF-8` (libc), `TimeZone=UTC`, контрольные суммы данных включены |
| Подключение | порт 25060, прямое (пулов нет); приватный хост `private-bfdb-do-user-48015624-0.i.db.ondigitalocean.com`, VPC `default-tor1` (10.118.0.0/20) |
| Сертификат сервера | `CN=bfdb-1`, выдан CA проекта DO, до 2029-02-03; SAN покрывает приватный хост, поэтому `verify-full` (ADR-018 п. 8) |
| CA проекта | `CN=3c2fc18c-71f4-4f2f-8987-b43a7ddfa6b7 Project CA`, до 2036-11-03; где лежит - «Секреты и CA» |
| Базы | `mal` (`malbe`) и `cp` (`cpbe`): владелец `doadmin`, схема `app` у `doadmin`, `pg_default_acl` пуст; `defaultdb` не используется (ADR-018 п. 4); служебная `_dodb`. Снимок `bf` (2026-12-04): ACL `{doadmin=CTc/doadmin}` - так же ждём у `mal` и `cp` |
| Объекты в каждой базе | `migrations.history`, `app.deo`, `public.cdc_heartbeat`, `debezium.debezium_offsets`; слот и публикация `<база>_slot` (ADR-021 п. 2-3) |
| Слоты | `pghoard_local` (physical, бэкапы DO), `mal_slot` и `cp_slot` (`pgoutput`, Debezium); до перехода - `bf_slot` |
| Расширения | `plpgsql`, `aiven_extras 1.1.22` (схема `aiven_extras`, владелец `postgres`); доступны ещё 73 (`pgcrypto`, `pg_trgm`, `vector`, `pg_stat_statements`, `pg_cron`, `postgis` и др.) |
| Реплики | нет |
| Доверенные источники | `k8s` (кластер `malinina`) и один `ip_addr` (адрес владельца, «Доступ с ноутбука») |
| Бэкапы | ежедневно в 18:01 UTC (`backup_hour=18`), 7 дней (`doctl databases backups <id>` - 8 строк, 2026-12-04); PITR в пределах 7 дней (WAL каждые 5 минут); диск шифруется LUKS (документация DO); восстановление не репетировалось (владелец 2026-12-04) |
| Окно обслуживания | суббота 08:49:31 UTC; было `pending=true`, содержимое неизвестно |

### Роли

| Роль | Суперпользователь | Прочее |
|---|---|---|
| `doadmin` | нет | LOGIN, CREATEROLE, CREATEDB, REPLICATION, BYPASSRLS; член `doadmin_group` -> `_doadmin_managed` -> `_doadmin_auditing`, `pg_create_subscription`, `pg_read_all_stats`, `pg_signal_autovacuum_worker`, `pg_signal_backend`, `pg_stat_scan_tables`. Единственный логин всех клиентов (ADR-018 п. 3) |
| `postgres`, `_dodb` | да | управляющие роли DO |
| `_dodb_repl`, `_dodb_rewind`, `_doadmin_monitor` | нет | репликация, перемотка, мониторинг DO |

### Параметры сервера (файл конфигурации DO)

| Группа | Параметры |
|---|---|
| Репликация и WAL | `wal_level=logical`, `max_replication_slots=20`, `max_wal_senders=20`, `max_slot_wal_keep_size=-1` (без предела), `wal_keep_size=2920MB`, `max_wal_size=2921MB`, `checkpoint_timeout=900s`, `wal_sender_timeout=60000ms`, `wal_compression=off`, `archive_mode=off` |
| Надёжность записи | `synchronous_commit=off`, `fsync=on`, `full_page_writes=on`, `wal_writer_delay=200ms` |
| Память | `shared_buffers=780MB`, `effective_cache_size=2341MB`, `work_mem=4MB`, `maintenance_work_mem=266MB` |
| Диск и планировщик | `random_page_cost=1`, `effective_io_concurrency=13`, `io_method=worker`, `jit=on` |
| Соединения и таймауты | `max_connections=100`, `superuser_reserved_connections=3`, `statement_timeout=0`, `lock_timeout=0`, `idle_in_transaction_session_timeout=24h` |
| Журнал | `log_min_duration_statement=1000ms`, `password_encryption=scram-sha-256` |

## Риски

| Что | Последствие | Где решено |
|---|---|---|
| `synchronous_commit=off` | после сбоя узла теряются до ~600 мс подтверждённых транзакций | ADR-018 п. 20-24 |
| `max_slot_wal_keep_size=-1`, диск 60 ГБ | остановленный Debezium копит WAL до заполнения диска | ADR-021 п. 21, 24; «Слот и публикация» |
| Один узел | обслуживание или сбой - простой; при пересоздании узла слот может потеряться | ADR-021, Revisit when |
| `aiven_extras` есть только на DO | SQL, который его вызывает, локально не работает; публикации `FOR TABLE` он не нужен | ADR-021 п. 3 |
| Один логин `doadmin` | утечка любого секрета БД даёт DDL, роли, чтение WAL, обход RLS | ADR-018, Consequences |

## Проверено на bfdb

Повторить, если DO сменит версию или параметры кластера.

| Что | Как | Результат |
|---|---|---|
| `SET LOCAL` (ADR-018 п. 21) | под `doadmin`: `BEGIN; SET LOCAL synchronous_commit = on; SHOW synchronous_commit; ROLLBACK; SHOW synchronous_commit;` | `on` внутри транзакции, `off` после `ROLLBACK` |
| SSL | `SHOW ssl`; `pg_stat_ssl` своего подключения | `on`; `TLSv1.3`, `TLS_AES_256_GCM_SHA384` |
| Нижняя версия TLS | `SHOW ssl_min_protocol_version` | `permission denied` (нужна `pg_read_all_settings`); DO параметр не показывает - принятый риск, ADR-018 п. 9 |
| Сертификат и SAN | `openssl s_client -starttls postgres -connect <хост>:25060` | см. «Снимок» |
| Права `public` | `has_schema_privilege('public', 'public', 'CREATE')` | `false`: у PUBLIC только USAGE |
| Алерт `cdc-heartbeat-stale` | остановка Debezium (2026-12-04) | пришёл через ~6 минут; после возврата heartbeat пошёл снова |

## Подключение для ручных запросов

- Функция `db_env` владельца: пароль из связки ключей macOS, переменные `DB_*` только у одной команды. Агенту -
  только чтение.
- Адрес ноутбука должен быть в доверенных источниках («Доступ с ноутбука»).
- URI из `doctl databases connection` не проходит проверку пароля - не использовать.

## Секреты и CA

Пароль `doadmin` лежит в пяти SealedSecret (ADR-018 п. 6) и в связке ключей владельца:

| SealedSecret | Файл в git | Исходник (вне git) | Запечатать |
|---|---|---|---|
| `malbe-secrets` (ns `bf`), семь `DB_*`, `DB_NAME=mal` | `deploy/apps/malbe/secrets.yaml` | `apps/malbe/.env.production` | `pnpm secrets:seal` |
| `cpbe-secrets` (ns `bf`), семь `DB_*`, `DB_NAME=cp` | `deploy/apps/cpbe/secrets.yaml` | `apps/cpbe/.env.production` | `pnpm secrets:seal` |
| `debezium-mal`, `debezium-cp` (ns `bf`): `DEBEZIUM_SOURCE_DATABASE_PASSWORD`, `DEBEZIUM_SOURCE_OFFSET_STORAGE_JDBC_CONNECTION_PASSWORD` (оба - пароль `doadmin`) | `deploy/debezium/secrets/debezium-mal.yaml`, `debezium-cp.yaml` | `deploy/debezium/.env.production` (один на оба) | `node scripts/seal-secret.ts --env deploy/debezium/.env.production --name debezium-<база> --namespace bf --out deploy/debezium/secrets/debezium-<база>.yaml` для `mal` и `cp` |
| `bfdb-monitoring` (ns `monitoring`): `DATA_SOURCE_PASS`, `DO_METRICS_USERNAME`, `DO_METRICS_PASSWORD` | `deploy/monitoring/bfdb/bfdb-monitoring.yaml` | `deploy/monitoring/.env.bfdb-monitoring.production` | блок ниже |

CA проекта - в четырёх местах (одинаковый PEM):

| Где | ConfigMap |
|---|---|
| `deploy/apps/malbe/values.yaml`, `dbCa.pem` | `malbe-db-ca` (ns `bf`) |
| `deploy/apps/cpbe/values.yaml`, `dbCa.pem` | `cpbe-db-ca` (ns `bf`) |
| `deploy/debezium/values.yaml`, `dbCa.pem` | `debezium-mal`, `debezium-cp` (ns `bf`) |
| `deploy/monitoring/bfdb/bfdb-ca.yaml` | `bfdb-ca` (ns `monitoring`) |

### Собрать файл `bfdb-monitoring` (смена пароля, потерянный файл)

`doctl` маскирует пароли, поэтому значения берутся из API токеном `doctl`. Ни одно значение не выводится на экран:

```
F=deploy/monitoring/.env.bfdb-monitoring.production; T=$(awk '/^access-token:/{print $2}' "$HOME/Library/Application Support/doctl/config.yaml"); P=$(curl -s -H "Authorization: Bearer $T" https://api.digitalocean.com/v2/databases/f74f65e6-0691-4550-bdad-a9fa5e108bc1/users/doadmin | jq -r .user.password); C=$(curl -s -H "Authorization: Bearer $T" https://api.digitalocean.com/v2/databases/metrics/credentials); printf 'DATA_SOURCE_PASS=%s\nDO_METRICS_USERNAME=%s\nDO_METRICS_PASSWORD=%s\n' "$P" "$(printf '%s' "$C" | jq -r .credentials.basic_auth_username)" "$(printf '%s' "$C" | jq -r .credentials.basic_auth_password)" > $F; chmod 600 $F
awk -F= '{v=substr($0,length($1)+2); print $1, "length", length(v), (v=="null"||v=="" ? "BAD" : "ok")}' $F
node scripts/seal-secret.ts --env $F --name bfdb-monitoring --namespace monitoring --out deploy/monitoring/bfdb/bfdb-monitoring.yaml
```

### Смена пароля `doadmin`

Выполняет владелец (агенту запись файла с паролем не разрешена). От сброса до выката все клиенты без доступа.

1. Сброс: `POST /v2/databases/f74f65e6-0691-4550-bdad-a9fa5e108bc1/users/doadmin/reset_auth` (ответ содержит пароль).
2. Новый пароль - в `DB_PASSWORD` файлов `apps/malbe/.env.production`, `apps/cpbe/.env.production` и в обе строки `deploy/debezium/.env.production`.
3. Запечатать все пять секретов (таблица выше; `bfdb-monitoring` - блоком выше), закоммитить `*.yaml`, не `.env*`.
4. После синка: `malbe`, `cpbe` и оба Debezium перезапускаются сами (хеш секрета в аннотациях, ADR-018 п. 19, ADR-021 п. 14);
   экспортёр и Prometheus - `kubectl -n monitoring rollout restart deploy/postgres-exporter deploy/prometheus-server`.
5. Связка ключей для `db_env`: `security add-generic-password -a doadmin -s bfdb -U -w`.

Логин эндпоинта метрик DO общий на аккаунт: смена (`PUT /v2/databases/metrics/credentials`) - затем блок
`bfdb-monitoring` и шаг 4 только для `monitoring`.

### Смена CA

1. `curl -s -H "Authorization: Bearer $T" https://api.digitalocean.com/v2/databases/f74f65e6-0691-4550-bdad-a9fa5e108bc1/ca | jq -r .ca.certificate | base64 -D`
   (macOS; `doctl databases get-ca` отдаёт другой формат).
2. Проверить: `openssl x509 -noout -subject -enddate`.
3. Заменить PEM во всех местах таблицы CA.

## Метрики

- `postgres_exporter`: `doadmin`, база подключения `defaultdb` (есть всегда, в отличие от баз приложений), статистика всех баз сервера, `verify-full` с ConfigMap `bfdb-ca` (ADR-017 п. 14); статистика через
  `pg_read_all_stats` и `pg_stat_scan_tables`. Без `pg_read_all_settings` не видны параметры только для
  суперпользователя и `pgstattuple`.
- Эндпоинт DO (задание `bfdb-do`): `https://bfdb-do-user-48015624-0.i.db.ondigitalocean.com:9273/metrics`, basic auth,
  CA проекта; доступен из кластера по правилу `k8s`.
- «WAL в слотах» на дашборде «Postgres» считает и `pghoard_local`; алерты WAL - на слот: `bfdb-slot-wal-warning-<база>`, `bfdb-slot-wal-critical-<база>` по `slot_name="<база>_slot"`.
- Правила и дашборды - `deploy/monitoring/grafana-values.yaml`.

## Миграции, слот и публикация

| Что | Где |
|---|---|
| Раннер | `apps/<backend>/scripts/migrate.ts` (`malbe` - база `mal`, `cpbe` - `cp`), Job миграций при деплое (ADR-019 п. 7, 14-20); история - `migrations.history` |
| Миграции | `apps/malbe/migrations/`, `apps/cpbe/migrations/` (`0000`, `0001`, `0002_slot.nTx.sql`), публикация - `repeatable/publication.sql` |
| Слот | `mal_slot`, `cp_slot`; локально `mal_dev_slot`, `cp_dev_slot`, в CI `mal_test_slot`, `cp_test_slot` |
| Алерты | `bfdb-slot-wal-warning-<база>` (> 5 GiB), `bfdb-slot-wal-critical-<база>` (> 15 GiB), метрика `pg_replication_slots_pg_wal_lsn_diff` |

Проверка (чтение, под `doadmin` в `mal` или `cp`):

```sql
select slot_name, active, pg_size_pretty(pg_wal_lsn_diff(pg_current_wal_lsn(), confirmed_flush_lsn)) from pg_replication_slots;
select * from pg_publication_tables;
select name, applied_at from migrations.history order by applied_at;
```

### Диск заполняется WAL слота

1. Сначала поднять Debezium («Debezium Server»): WAL освободится, когда он догонит.
2. Если Debezium не поднять, а диск подходит к концу - владелец удаляет слот своей базы: `select pg_drop_replication_slot('<база>_slot');`.
   **CDC теряет позицию: изменения между удалением и новым слотом не доставляются.**
3. Миграция слота уже в истории и сама его не вернёт: новый слот владелец создаёт оператором из `0002_slot.nTx.sql`.

## Debezium Server

Устройство - ADR-021 п. 10-20. Здесь - где что и как управлять.

| Что | Где |
|---|---|
| Настройки | `deploy/debezium/application.properties` (кластер и `compose.yaml`); отличия среды и базы - `DEBEZIUM_SOURCE_*` (в т. ч. `DEBEZIUM_SOURCE_TOPIC_PREFIX`) |
| Кластер | чарт `deploy/debezium`, релиз на базу: Application `debezium-mal`, `debezium-cp` (автосинк, `selfHeal`), значения `values-mal.yaml`, `values-cp.yaml`, namespace `bf`, метки `app.kubernetes.io/name=debezium`, `app.kubernetes.io/instance=<релиз>` |
| Секрет | SealedSecret `debezium-mal`, `debezium-cp`, «Секреты и CA» |
| Пробы | liveness `/q/health/live` (503 `DOWN`, если движок упал, а процесс жив - под перезапускается), readiness `/q/health/ready` |

- Включить или выключить: `replicas` в `deploy/debezium/values-<база>.yaml` (`1` или `0`), через PR. При `0` слот копит WAL.
- Временная остановка руками: `kubectl -n bf scale deploy/debezium-<база> --replicas=0` - `selfHeal` вернёт реплику, поэтому
  сначала снять автосинк Application `debezium-<база>`, после - вернуть.
- Доставку проверяют `pnpm cdc:test:malbe` и `pnpm cdc:test:cpbe` в CI; локально - `pnpm local:cdc`, затем они же.
- Заголовок `Nats-Msg-Id` - строка JSON в кавычках (Debezium Server пишет заголовки только как JSON); служебный
  heartbeat Debezium идёт на `<база>.debezium.<база>` (`mal.debezium.mal`, `cp.debezium.cp`; ADR-021 п. 17, 20).

## Переход на базы mal и cp

Один раз, CUTOVER-1 (решение владельца 2026-12-04, ADR-018 п. 4, ADR-021). Запись в `bfdb` - только владелец (red
flag 1): шаги 1 и 6. Остальное - агент (`kubectl`, `nats` в кластере, ADR-005) и владелец в GitHub (шаг 3).
Бизнес-данных в `bf` нет (только `deo` и `cdc_heartbeat`), переносить нечего: `mal` и `cp` наполняют миграции. Id
кластера `bfdb` - `f74f65e6-0691-4550-bdad-a9fa5e108bc1`. Пароль - в окружении `psql` (`PGPASSWORD`), не в строке
подключения.

1. Владелец, до слияния PR: пустые базы (сделано 2026-12-04). Схему `app` создаёт раннер миграций (ADR-019 п. 4).

   ```zsh
   doctl databases db create f74f65e6-0691-4550-bdad-a9fa5e108bc1 mal
   doctl databases db create f74f65e6-0691-4550-bdad-a9fa5e108bc1 cp
   ```

2. Агент, до слияния PR: старые стримы. JetStream резервирует `max_bytes` каждого стрима в пределах тома 10 GiB:
   при `BF` (6 GiB) и `CDC` (2 GiB) новый стрим в 3 GiB не помещается, Job `nats-streams` падает, а хук для той же
   ревизии не повторяется. Старый Debezium после этого не доставляет события; его убирает шаг 5.
   `kubectl -n bf exec deploy/nats-box -- nats stream rm BF -f`, то же для `CDC`.
3. Владелец: пакеты GHCR `bf-malbe`, `bf-malfe`, `bf-cpbe`, `bf-cpfe` создаются первой публикацией из `main`
   приватными; шаг CI «Pull the images anonymously» называет каждый такой пакет. Каждому - видимость Public
   (runbook `github-settings.md`, «Сделать пакет образа публичным», ADR-025), затем Re-run failed jobs.
4. Слияние PR: root создаёт `malbe`, `malfe`, `cpbe`, `cpfe`, `debezium-mal`, `debezium-cp`; `nats-streams` создаёт
   `MAL`, `MAL_CDC`, `CP`, `CP_CDC`. Пока бот не записал SHA новых образов в `deploy/apps/<app>/image.yaml`, поды
   новых приложений в `ImagePullBackOff`, а Debezium перезапускается без слота. После коммита бота Job миграций
   создаёт в `mal` и `cp` схему `app`, таблицы, `<база>_slot` и публикацию, и Debezium подключается. Ожидаемо до
   шага 5: `cdc-heartbeat-stale-mal` и `-cp` горят, пока нет образов и миграций; старые Ingress `backend` и
   `frontend` делят хост и путь с `malbe` и `malfe`, Traefik отвечает любым из них. Поэтому шаг 5 - сразу после
   коммита бота.
5. Агент: старые Application и их объекты. У Application нет finalizer: удаление файла или Application объекты не
   удаляет (ADR-026 п. 11). Старый Debezium останавливается до шага 6 - активный слот не удалить.

   ```zsh
   kubectl -n argocd delete application backend frontend debezium
   kubectl -n bf delete deploy/backend deploy/frontend deploy/debezium svc/backend svc/frontend \
     ingress/backend ingress/frontend middleware.traefik.io/backend-rate-limit middleware.traefik.io/frontend-rate-limit \
     networkpolicy/backend networkpolicy/frontend sa/backend sa/frontend job/backend-migrate \
     configmap/backend-db-ca configmap/debezium sealedsecret/backend-secrets sealedsecret/debezium
   ```

   Так же - `malfbe`: первое имя backend пирожных, 2026-12-04 переименован в `malbe` (решение владельца).

   ```zsh
   kubectl -n argocd delete application malfbe
   kubectl -n bf delete deploy/malfbe svc/malfbe ingress/malfbe middleware.traefik.io/malfbe-rate-limit \
     networkpolicy/malfbe sa/malfbe job/malfbe-migrate configmap/malfbe-db-ca sealedsecret/malfbe-secrets --ignore-not-found
   ```

6. Владелец: слот и база `bf`. Слот - первым: брошенный, он держит WAL без предела; алерты `bfdb-slot-wal-*` идут по
   каждому `slot_name` и до этого шага сработают на `bf_slot`.

   ```zsh
   db_env sh -c 'PGPASSWORD="$DB_PASSWORD" psql "host=$DB_HOST port=$DB_PORT dbname=defaultdb user=$DB_USERNAME sslmode=$DB_SSLMODE" -c "SELECT pg_drop_replication_slot(\$\$bf_slot\$\$)"'
   doctl databases db delete f74f65e6-0691-4550-bdad-a9fa5e108bc1 bf
   ```

7. Агент, проверка: `kubectl -n argocd get applications` - все `Synced` и `Healthy`; `https://malinina.ca/healthz`,
   `https://malinina.ca/api/health`, `https://cp.malinina.ca/healthz`, `https://cp.malinina.ca/api/health` - 200;
   `select slot_name, active from pg_replication_slots` - `mal_slot` и `cp_slot` активны, `bf_slot` нет;
   `nats stream ls` - ровно `MAL`, `MAL_CDC`, `CP`, `CP_CDC`; алерты `cdc-heartbeat-stale-mal` и `-cp` в норме.
   Затем владелец удаляет пакеты GHCR `bf-backend`, `bf-frontend` и `bf-malfbe`; CUTOVER-1 уходит в архив.

## Паритет с локальной средой

`compose.yaml` и `deploy/local/postgres/init/` повторяют версию, кодировку и локаль, WAL и слоты, `synchronous_commit`,
память, планировщик, таймауты и `doadmin` с членством (ADR-029). После правки init - `pnpm local:reset`.
Не повторяются: `aiven_extras`, служебные роли DO, `pghoard`, SSL, лимиты CPU и памяти тарифа.

## Не проверено

- Поведение слота и Debezium при потерянной `off`-транзакции (ADR-018 п. 24).
- Срабатывание алертов WAL слота: порог 5 GiB не достигался.
- `shared_preload_libraries` (запрос не вернул параметр).
- Восстановление из бэкапа и PITR: не репетировались (владелец 2026-12-04).
- Что содержит ожидающее обслуживание: `doctl databases maintenance-window get f74f65e6-0691-4550-bdad-a9fa5e108bc1` на
  2026-12-04 - суббота 08:49 UTC, `pending: true`, содержимое `doctl` не показывает.
- Лимит подключений тарифа и поведение при превышении.

## Доступ с ноутбука

`scripts/db-allow-me.sh` берёт текущий публичный адрес (`api.ipify.org`), сверяет с `doctl databases firewalls list` и,
если адреса нет, выполняет `doctl databases firewalls replace` с двумя правилами: кластер и этот адрес. **Остальные
правила затираются.**

- Запуск: `BF_DB_ID=<id базы> BF_K8S_ID=<id кластера> sh scripts/db-allow-me.sh [--dry-run] [--force]`; без `--force`
  не чаще раза в 10 минут. Идентификаторов в репозитории нет.
- Автозапуск: строка в `~/.zshrc` владельца, в фоне при старте терминала.
- Журнал: `~/.cache/bf/db-allow-me.log`.
- Ограничение: адрес разрешается с любой сети, из которой открыт терминал.

## Diagnose

- Кластер: `doctl databases get f74f65e6-0691-4550-bdad-a9fa5e108bc1`; параметры:
  `doctl databases configuration get f74f65e6-0691-4550-bdad-a9fa5e108bc1 --engine pg`.
- Слоты и удерживаемый WAL (под `doadmin`): `select slot_name, active, wal_status, pg_size_pretty(pg_wal_lsn_diff(pg_current_wal_lsn(), restart_lsn)) from pg_replication_slots`.
- Debezium: `kubectl -n bf get pods -l app.kubernetes.io/name=debezium`, `kubectl -n bf logs deploy/debezium-mal`, `deploy/debezium-cp`.
- Недоступность, вероятные причины по убыванию: обслуживание или рестарт узла; кончились подключения
  (`max_connections=100`); диск заполнен WAL слота.

## Rollback

- Схема - только новая миграция (ADR-019 п. 1).
- Данные - новый кластер из бэкапа или на момент времени в пределах 7 дней:
  `doctl databases fork <имя> --restore-from-cluster-id f74f65e6-0691-4550-bdad-a9fa5e108bc1 --restore-from-timestamp '<YYYY-MM-DD HH:MM:SS +0000 UTC>' --wait`,
  затем перенацелить секреты приложений; не репетировалось.
- Потеря кластера `malinina` базу не затрагивает: перенацелить правило `k8s` на новый кластер - [recovery.md](recovery.md).
