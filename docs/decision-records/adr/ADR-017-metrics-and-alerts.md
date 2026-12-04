# ADR-017: Метрики, дашборды и алерты

| | |
| --- | --- |
| **Status** | Accepted |
| **Date** | 2026-12-03 |
| **Author** | агент |
| **Decided by** | владелец в чате 2026-11-16..18: стек в кластере на постоянных томах, Telegram - единственный канал, Grafana публично только через Google, виджеты загрузки по компонентам, дашборд и алерты Postgres; один логин `doadmin` - владелец 2026-12-03. Движок, пороги, запросы, размеры, версии - агент (ADR-005) |
| **Tags** | stack, observability, metrics, alerting, dashboard, security |

## Context
- Срок сертификата `malinina-ca` (на балансировщике DO) и WAL слота - числа без строки лога: алерт по LogQL их не видит. Просроченный сертификат останавливает сайт.
- Grafana уже нужна для логов (ADR-016); метрики дают узлы, поды, Traefik, NATS, `bfdb`; `/metrics` приложения нет.
- Кластер - 3 узла; `metrics-server` нет; новый узел - только владелец и по замерам.
- Изнутри Postgres не видно CPU, памяти и диска сервера `bfdb`; у DO есть эндпоинт метрик кластера базы для Prometheus (`:9273`, basic auth, имена метрик не опубликованы).
- Kubernetes ставит поды по requests, не по использованию: «сколько места осталось» - это запрошенное, не потреблённое.
- Продуктовые метрики - METRICS-1, не здесь. Метки метрик без персональных данных (ADR-030).

## Options considered
| Развилка | Выбрано | Отклонено и почему |
| --- | --- | --- |
| Движок метрик | чарт `prometheus`, только server | kube-prometheus-stack: оператор и CRD ради десятка статических целей; VictoriaMetrics: ещё стек и диалект без выигрыша |
| Сбор метрик | Prometheus тянет сам | Alloy со скрейпом и remote write: лишний хоп |
| Движок алертов | алертинг Grafana, файлы provisioning | Alertmanager: второй движок и формат правил |
| Доступ к Grafana | публично `log.malinina.ca`, только Google | `kubectl port-forward`: только с ноутбука; путь `malinina.ca/log`: общий origin, сессия Grafana досталась бы XSS приложения |
| Срок сертификата | blackbox, только TLS-рукопожатие | проба HTTP 2xx: 404 или 5xx скрыли бы сертификат |
| Метрики `bfdb` | `postgres_exporter` и эндпоинт DO | только экспортёр: нет CPU, памяти, диска сервера; только DO: нет слотов и WAL |
| Виджет загрузки | плагин Business Charts | встроенные `gauge`, `piechart`: нет полукруга из сегментов по данным |
| Группы виджета | в коде панели, один запрос | запрос на группу: 11 запросов, под без группы пропадает, сумма не 100% |

## Decision
### Стек
1. Всё в namespace `monitoring` (Loki и Alloy - туда же, ADR-016). ArgoCD-приложения в `deploy/argocd/`: `prometheus` (с kube-state-metrics и node-exporter), `blackbox-exporter`, `postgres-exporter`, `grafana`; автосинк без prune.
2. Prometheus - чарт `prometheus-community/prometheus`, только server: Alertmanager и Pushgateway выключены; значения - `deploy/monitoring/prometheus-values.yaml`.
3. Grafana - чарт `grafana-community/grafana` (старый `grafana/grafana` остановлен на 10.5.15), одна на метрики и логи; значения - `deploy/monitoring/grafana-values.yaml`.
4. Версии чартов точные (ADR-006), номера - только в `deploy/argocd/*.yaml`; digest образов сторонних чартов не закрепляется (ADR-025).
5. Prometheus - один под, том 10 GiB `do-block-storage-retain` (ADR-023), хранение `15d` и `8GB`: что наступит раньше.
6. Каждое задание скрейпа явное (namespace, метка пода, имя порта или фиксированный адрес); задания по аннотации `prometheus.io/*` выключены. Сейчас 10: `prometheus`, `kubernetes-nodes` (только `kubelet_volume_stats_*`), `kubernetes-nodes-cadvisor` (только CPU и память контейнеров), `kube-state-metrics`, `node-exporter`, `traefik`, `nats`, `postgres-exporter`, `bfdb-do`, `blackbox-tls`.
7. UI Prometheus и blackbox - только ClusterIP и `kubectl port-forward`.

### Источники
8. Traefik: метрики на порту 9100 `metrics`, на Service не выставлен (балансировщик пересылает только порты Service).
9. NATS: `promExporter` (sidecar, 7777 `prom-metrics`); NetworkPolicy `nats` пускает на 7777 только namespace `monitoring`, 8222 закрыт.
10. kube-state-metrics: `collectors` - `pods`, `nodes`, `deployments`, `daemonsets`, `statefulsets`, `persistentvolumeclaims`; по умолчанию его ClusterRole читала бы каждый Secret кластера.
11. node-exporter слушает адрес узла в VPC (`listenOnAllInterfaces: false`): он в host network.
12. Сертификат: blackbox_exporter, модуль `tls_expiry` (`prober: tcp`, `tls: true`, без HTTP), цели `malinina.ca:443` и `cp.malinina.ca:443` (один сертификат, два имени), раз в минуту, метрика `probe_ssl_earliest_cert_expiry`. Service Traefik несёт `do-loadbalancer-hostname: malinina.ca`, иначе проба изнутри кластера видит не сертификат балансировщика.
13. `bfdb` - оба источника: `postgres_exporter` (соединения, транзакции, кэш, размеры, блокировки, долгие транзакции, слоты и WAL) и эндпоинт DO, задание `bfdb-do` (CPU, память, диск сервера; `https`, basic auth из файлов, CA проекта, раз в минуту).
14. `postgres_exporter`: логин `doadmin` (ADR-018, отдельной роли нет), приватный хост, база подключения `defaultdb` (есть всегда, в отличие от `mal` и `cp`; `pg_stat_database` - по всем базам сервера), `verify-full` с CA (ConfigMap `bfdb-ca`); исключены `_dodb`, `template0`, `template1` и коллектор `wal` (`pg_ls_waldir` недоступен `doadmin`); без RBAC и токена, не root, корень только на чтение.

### Алерты
15. Движок - алертинг Grafana для метрик и логов (LogQL); правила, contact point и политика - файлы provisioning в `grafana-values.yaml`. Alertmanager нет.
16. Канал - Telegram-бот, только владельцу; токен и chat id - переменные окружения из секрета. Группировка по `alertname` и папке; повтор warning - 12 ч, critical - 1 ч.
17. Где «нет данных» значит «пропало» (сертификат, цели, Prometheus, `bfdb`), правило срабатывает на NoData; поды, тома и соединения - нет. Пороги - выбор агента, не замер.
18. Правила (алерты WAL слота и молчания CDC - ADR-021):

    | Правило | Условие | Ожидание | Серьёзность |
    | --- | --- | --- | --- |
    | сертификат | 14-30 дней до истечения | 10 мин | warning |
    | сертификат | меньше 14 дней | 5 мин | critical |
    | цель скрейпа | `up < 1` | 5 мин | warning |
    | под перезапускается | больше 2 рестартов за 30 мин | 0 | warning |
    | том заполняется | свободно меньше 10% | 15 мин | warning |
    | Prometheus | `up{job="prometheus"} < 1`, ошибка запроса | 5 мин | critical |
    | `bfdb` недоступна | `pg_up < 1` | 5 мин | critical |
    | соединения `bfdb` | больше 80% от предела | 10 мин | warning |
    | диск `bfdb` | занят больше 80% (метрика DO) | 10 мин | critical |

19. Правила «Grafana не работает» нет: упавшая Grafana молчит.

### Grafana: доступ, секреты, хранение
20. Публично на `https://log.malinina.ca` - отдельный origin от приложения. TLS - на балансировщике (`*.malinina.ca`), Ingress через Traefik, Middleware `grafana-rate-limit`: 20 запросов в секунду, всплеск 60, по IP клиента (`depth: 1`).
21. Вход только Google OAuth: форма скрыта, `allow_sign_up=false`; единственного пользователя (Admin) создают по API после синка (runbook), адрес владельца в репозиторий не пишется; `oauth_allow_insecure_email_lookup` и `skip_org_role_sync` включены; клиент OAuth в режиме Testing с владельцем единственным тестовым пользователем.
22. Пароль администратора - ключ на крайний случай, API через `port-forward`; базовая аутентификация API включена, публичный `/api` её тоже принимает.
23. `cookie_secure`, `cookie_samesite=lax`, `content_security_policy`; внешние снимки и анонимный вход выключены.
24. SealedSecret `grafana-env` (`GF_AUTH_GOOGLE_CLIENT_ID`, `GF_AUTH_GOOGLE_CLIENT_SECRET`, `GF_SECURITY_ADMIN_PASSWORD`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`) в `deploy/monitoring/grafana-secret/` - источник Application `grafana`: без него синк падает. Пароль администратора - через `admin.existingSecret`.
25. SealedSecret `bfdb-monitoring` (`DATA_SOURCE_PASS`, `DO_METRICS_USERNAME`, `DO_METRICS_PASSWORD`) и ConfigMap `bfdb-ca` в `deploy/monitoring/bfdb/` - источник Application `prometheus`; под Prometheus монтирует только два ключа эндпоинта. Оба секрета запечатывает `scripts/seal-secret.ts` (ADR-028).
26. Состояние Grafana (пользователи, состояние алертов, молчания) - SQLite на томе 10 GiB `do-block-storage-retain`, стратегия `Recreate` (ADR-023).

### Права и размеры
27. ClusterRole Prometheus и kube-state-metrics - только `get`, `list`, `watch` (чтение ConfigMap кластера Prometheus-ом принято); у Grafana, blackbox, node-exporter и `postgres_exporter` токена нет. Egress не ограничен (ADR-030): Grafana ходит к Google и Telegram.
28. Requests - замер 2026-12-04 (максимум за 7 дней с запасом; цифры - в `docs/runbooks/malinina-kubernetes.md`, «Замеры»), limits не заданы (OOM на выдуманном потолке теряет голову TSDB); числа - только в значениях `deploy/`. Тома 10Gi и хранение `15d` / `8GB` подтверждены замером. Не помещается - отбрасываются node-exporter, kube-state-metrics, exporter NATS, узел не добавляется.

### Дашборды
29. Дашборды - файлы в git (ConfigMap `consumption-dashboard` «Потребление», домашний; `postgres-dashboard` «Postgres»), правка в UI выключена.
30. Виджеты загрузки CPU, памяти и томов - плагин Business Charts `volkovlabs-echarts-panel`, точная версия в `plugins`, ставится до старта Grafana и сам не обновляется.
31. Дуга - выделено (CPU и память: requests работающих подов; тома: занятое на PVC), остаток - Free; центр - используется сейчас. Все доли - от одной ёмкости (allocatable узлов или сумма PVC), сумма 100%. Диски узлов не входят.
32. Сегменты - компоненты: FE, BE, NATS, Debezium, kube, Traefik, «Prometheus + экспортёры», Grafana, ArgoCD; не попавшее - «Прочее», видно, когда непусто. Правило «кто есть кто» по namespace и имени пода или тома - только в коде панели (`GROUPS`).

## Consequences
- Плюс: срок сертификата, диск `bfdb` и WAL не зависят от ручной проверки; один движок алертов для метрик и логов; правила, дашборды, datasource и contact point - в git, потеря тома теряет только историю.
- Минус: публичная поверхность `log.malinina.ca`; ставка на Google OAuth и одного пользователя; публичный `/api` принимает пароль администратора.
- Минус: упавшая Grafana молчит, внешнего heartbeat нет.
- Минус: Prometheus и Grafana - по одному поду на томе: при потере узла метрик и алертов нет минуты.
- Минус: requests, тома и срок хранения угаданы; проба сертификата - изнутри кластера.
- Минус: Telegram - внешний сервис и учётная запись владельца.
- Минус: экспортёр держит пароль `doadmin` (DDL, REPLICATION); смена его или логина эндпоинта DO - перезапечатать `bfdb-monitoring`.
- Минус: код JavaScript в JSON дашборда; новый или переименованный компонент попадает в «Прочее»; без доступа к grafana.com при старте пода виджеты не рисуются.

## Confirmation
- `pnpm charts` рендерит каждый чарт по закреплённой версии с этими значениями.
- `pnpm charts:test` (`scripts/charts.test.ts`): точные версии, хранение и тома, права, задания скрейпа, источники, двенадцать правил, Ingress с лимитом, вход только Google, шифртекст секретов, виджеты; без проверки - только поведение на кластере.
- Runbook `docs/runbooks/malinina-kubernetes.md`, «Мониторинг», «Проверки после синка»: живые проверки, включая сертификат балансировщика в пробе и тест Telegram.
- Владелец раз в месяц сверяет счёт DO с томами.

## Revisit when
- Пропущенный из-за упавшей Grafana алерт стоил инцидента: внешний heartbeat или Alertmanager с независимым получателем.
- Нужен push метрик снаружи или `/metrics` backend: сборщик и NetworkPolicy.
- Пошёл трафик событий или пользователей: requests перемеряются (замер 2026-12-04 - без нагрузки), либо стек не помещается на узлах.
- Проба перестала видеть сертификат балансировщика: проба снаружи кластера.
- Больше одного пользователя Grafana или атака на `/api`: вернуть только `port-forward` или закрыть базовую аутентификацию.
- Prometheus не помещается в 8GB за 15 дней (кардинальность).
- Одного получателя Telegram мало.
- В «Прочее» что-то попало.
- Плагин потерял подпись или встроенная панель научилась сегментам по данным.
- Появились таблицы приложения: включать ли `stat_statements`; появилась роль только на чтение (ADR-018): экспортёр переходит на неё.

## Related
- ADR-005, ADR-006, ADR-016, ADR-018, ADR-021, ADR-022, ADR-023, ADR-025, ADR-026, ADR-027, ADR-028, ADR-030.
- Backlog: OBS-2, METRICS-1; архив MON-2, CERT-1.
- Runbooks: `docs/runbooks/malinina-kubernetes.md` («Мониторинг»), `docs/runbooks/bfdb-postgres.md`.
