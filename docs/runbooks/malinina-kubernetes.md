# Runbook: malinina (DO Kubernetes)

Serves: владелец-оператор и агент, действующий за него. Чтобы кластер можно было сверить, сопровождать и пересобрать (ADR-023 п. 4).
Рядом: база - [bfdb-postgres.md](bfdb-postgres.md) (там же Debezium); хранилище - [spaces.md](spaces.md); ArgoCD и выкат
приложений - [argocd.md](argocd.md); потеря кластера - [recovery.md](recovery.md).

Чтение состояния: `doctl kubernetes | compute`, `kubectl get`, `helm list` (контекст `do-tor1-malinina`). Содержимое Secret не читается.

## Снимок

| Что | Значение |
|---|---|
| Кластер | `malinina`, id `6269b383-1fee-4f12-b7b2-6b49f4264c26`, регион TOR1, Kubernetes 1.37.0-do.2 |
| Обновление | автообновление выключено, surge-обновление включено; окно обслуживания ежедневно с 03:00, 4 часа (часовой пояс не проверен) |
| Control plane | без HA |
| Узлы | пул `pool-frei`, 3 x `s-2vcpu-4gb`, без автомасштабирования; Debian 13, containerd 2.3.3; у узлов публичные IP, в VPC `10.118.0.3`-`.5` |
| Сеть | VPC `default-tor1` (10.118.0.0/20), pod 10.108.0.0/16, service 10.109.0.0/19; CNI Cilium с Hubble; есть CRD Gateway API и `GatewayClass cilium` |
| Хранилище | StorageClass `do-block-storage` (по умолчанию, Delete), `-retain`, `-xfs`, `-xfs-retain`; тома NATS, Prometheus, Grafana, Loki по 10 GiB, Retain, PV в `deploy/volumes/` (ADR-023 п. 6-8) |
| Образы | GHCR (ADR-025); DO Container Registry не используется |
| Проект DO | `first-project` (по умолчанию), в нём же `bfdb` |
| Cloud firewall | `k8s-6269b383-...-worker`: вход только из 10/8, 172.16/12, 192.168/16; `k8s-public-access-...`: входящих правил нет |
| Metrics API | нет metrics-server: `kubectl top` и HPA не работают; потребление - дашборд «Потребление» в Grafana (ADR-017 п. 29) |

## Что работает в кластере

Всё, кроме самого ArgoCD, ставит ArgoCD из `deploy/argocd/` (ADR-026 п. 6, 7); список Application - `kubectl -n argocd get applications`.

| Namespace | Содержимое | Application |
|---|---|---|
| `argocd` | ArgoCD (Helm-релиз `argocd`, chart `argo-cd` 10.11.6), только `AppProject default`; UI `argocd.malinina.ca`, вход Google ([argocd.md](argocd.md)) | `root`, `argo-cd` |
| `traefik` | Traefik, 2 пода, Service `traefik` держит балансировщик | `traefik` |
| `kube-system` | компоненты DO (Cilium, CoreDNS, Hubble, CSI, konnectivity, агенты); контроллер Sealed Secrets | `sealed-secrets` |
| `bf` | `malfe`, `malbe`, `cpfe`, `cpbe` (чарт `app`), `debezium-mal` и `debezium-cp` (по 1 реплике), NATS (`nats-0`, `nats-box`), Job `nats-streams`, `malbe-migrate`, `cpbe-migrate` | `malfe`, `malbe`, `cpfe`, `cpbe`, `debezium-mal`, `debezium-cp`, `nats`, `nats-streams` |
| `monitoring` | Prometheus (с kube-state-metrics и node-exporter), blackbox_exporter, postgres_exporter, Grafana, Loki (`loki-0`), Alloy | `prometheus`, `blackbox-exporter`, `postgres-exporter`, `grafana`, `loki`, `alloy` |
| cluster | PV томов | `volumes` (волна -1) |

Не установлено: metrics-server.

## Вход в кластер: Load Balancer, сертификат, DNS

Решения - ADR-027 п. 5-13; манифест - `deploy/argocd/traefik.yaml`.

| Что | Значение |
|---|---|
| Load Balancer | id `77882fbb-5a96-4620-bacf-549e1dba0bee`, тип `REGIONAL`, IPv4 `209.38.0.223`, IPv6 `2604:a880:cad:d0:0:1:d312:8001`; создан Service `traefik` в `traefik` |
| Правила | 80 http -> http, 443 https -> http с сертификатом `malinina-ca`, редирект http -> https |
| Сертификат | `malinina-ca` (`b6041d52-...`), Let's Encrypt (`lets_encrypt`), `malinina.ca` и `*.malinina.ca`, до 2027-02-09; продлевает DO сам каждые 60 дней, пока DNS зоны у DO (NS у регистратора - `ns1-3.digitalocean.com`, `dig NS malinina.ca` 2026-12-04); при продлении меняется id, имя - нет, Traefik ссылается по имени |
| DNS | зона `malinina.ca` на DO (NS `ns1-3.digitalocean.com`), TTL 300: A `@` и A `*` на IPv4, AAAA `@` на IPv6; AAAA `*` нет |
| Аннотации Service | `do-loadbalancer-certificate-name: malinina-ca` (по имени: id Let's Encrypt меняется при продлении; `certificate-id` в файле быть не должно - при двух аннотациях DO берёт id), `-type: REGIONAL`, `-protocol: http`, `-tls-ports: 443`, `-redirect-http-to-https: true`, `-hostname: malinina.ca` (для пробы сертификата, ADR-017 п. 12) |
| Порты Service | только 80 и 443; метрики 9100 есть в поде, не в Service (ADR-017 п. 8) |
| TLS | завершается на балансировщике, внутри VPC http (принятый риск, ADR-030 п. 6) |
| Доверенные адреса | `forwardedHeaders.trustedIPs` = `10.118.0.0/20` (ADR-027 п. 12) |

Поведение DO и Traefik, которое надо помнить:

1. **Тип балансировщика не меняется.** Без аннотации `-type` DOKS создаёт `REGIONAL_NETWORK` (TCP pass-through, без сертификата и редиректа); поставленная потом аннотация откатывается DO. Лечение: `kubectl -n traefik delete svc traefik`, синк ArgoCD создаст Service и новый балансировщик нужного типа.
2. **Заголовки безопасности - только на запросе с маршрутом.** Безмаршрутный 404 Traefik отдаёт без них. Проверять на `curl -sI https://malinina.ca/`.
3. **DO сам пишет DNS.** Подключение сертификата к новому балансировщику добавляет в зону A `@` и AAAA `@` (TTL 3600). Лишние удалить. `doctl compute domain records update` без `--record-ttl` сбрасывает TTL в 3600: указывать всегда.

Проверки владельца, только чтение:

- Сертификат: `doctl compute certificate list --format ID,Name,Type,DNSNames,NotAfter,State`.
- Балансировщик: `doctl compute load-balancer get 77882fbb-5a96-4620-bacf-549e1dba0bee -o json` - тип, правила, сертификат, редирект как в таблице.
- DNS: `doctl compute domain records list malinina.ca --format ID,Type,Name,Data,TTL` - ровно одна A `@`, одна A `*`, одна AAAA `@`.
- Делегирование у регистратора: `dig NS malinina.ca +short` - `ns1-3.digitalocean.com`.
- Кластер: `doctl kubernetes cluster get malinina -o json` - автообновление, окно обслуживания и его часовой пояс.

Результат 2026-12-04 (агент, `doctl` и `dig`): сертификат `lets_encrypt`, `malinina.ca` и `*.malinina.ca`, до 2027-02-09; балансировщик `REGIONAL`, `active`, правила как в таблице, редирект включён; DNS - ровно A `@`, A `*`, AAAA `@`; NS у регистратора - `ns1-3.digitalocean.com`; кластер 1.37.0-do.2, автообновление выключено, окно - любой день 03:00 UTC, 4 часа (время окна в API DO - UTC), пул `pool-frei` 3 x `s-2vcpu-4gb`, HA нет.

### Лимит частоты и IP клиента

Решение - ADR-027 п. 12, 13; шаблон - `deploy/charts/app/templates/ratelimit.yaml`; значения и их причина - `ingress.rateLimit` в `deploy/apps/<app>/values.yaml`.

- Счёт по IP клиента, отдельно в каждом поде Traefik: при двух репликах клиент проходит примерно вдвое больше заданного. Сверх лимита - `429`.
- Ключ - `ipStrategy.depth: 1`, крайняя правая запись `X-Forwarded-For`, которую дописал балансировщик. Свой `X-Forwarded-For` клиента ключ не меняет: он стоит левее.
- Пробы kubelet идут в под напрямую и в лимит не попадают.
- Приложение получает `X-Forwarded-For: <клиент>, <узел>` и `X-Real-Ip: <узел>`. IP клиента - вторая запись справа в `X-Forwarded-For` (два доверенных прокси: балансировщик и Traefik), не `X-Real-Ip`.

Проверка с ноутбука:

```
seq 1 300 | xargs -P 60 -I{} curl -s -o /dev/null -w '%{http_code}\n' https://malinina.ca/api/health | sort | uniq -c
```

Среди ответов есть `429`; то же с `-H 'X-Forwarded-For: 203.0.113.{}'` - тоже `429`; через несколько секунд одиночный запрос снова `200`.

## Миграция ingress: Traefik на новом кластере

Для пересборки ([recovery.md](recovery.md)). Одновременно один балансировщик. Шаги выполняет агент (ADR-005): `kubectl`, `helm`, `doctl compute` на чтение и запись DNS. Отката к `ingress-nginx` нет: Traefik чинится вперёд правкой `deploy/argocd/traefik.yaml` и слиянием.

1. Сертификат `malinina-ca` есть и `verified`: `doctl compute certificate list --format ID,Name,DNSNames,NotAfter,State`. Записи DNS: `doctl compute domain records list malinina.ca --format ID,Type,Name,Data,TTL`; TTL каждой записи 300 (`doctl compute domain records update malinina.ca --record-id <id> --record-ttl 300`); если TTL был больше, дождаться его истечения.
2. Корень применён: `kubectl -n argocd get applications`.
3. Другого ingress-контроллера с балансировщиком нет. Если стоит `ingress-nginx`: `helm -n ingress-nginx uninstall ingress-nginx`, проверить, что `doctl compute load-balancer list` его балансировщик не содержит, удалить пустой namespace.
4. Корень создаёт Application `traefik` (файл не в `directory.exclude`, ADR-026 п. 7): `kubectl -n argocd get application traefik` - `Synced` и `Healthy`; `kubectl -n traefik get pods` - два `Running`. Если синк упал на `Middleware` раньше CRD - повторить синк; не проходит - перенести заголовки в `providers.file` того же файла. Сразу проверить тип (шаг 5); при `REGIONAL_NETWORK` - поведение 1 выше.
5. Новый адрес: `kubectl -n traefik get svc traefik`, `doctl compute load-balancer list --format ID,Name,IP,Status` до `active`; `doctl compute load-balancer get <id> -o json` - тип `REGIONAL`, правила 80 и 443 `http`, сертификат на 443, редирект, IPv6.
6. Мимо DNS: `curl -sI --resolve malinina.ca:443:<IP> https://malinina.ca/` - ответ от Traefik (404 без приложений). Ответ на `:80` - редирект самого балансировщика, до Traefik не доходит и доказательством не служит.
7. DNS: оставить по одной A `@`, A `*`, AAAA `@` (лишние, добавленные DO, удалить - поведение 3); оставшиеся: `doctl compute domain records update malinina.ca --record-id <id> --record-data <адрес> --record-ttl 300`. Нет IPv6 - AAAA `@` удалить.
8. После TTL: `dig +short malinina.ca`, `dig +short anything.malinina.ca` - новый IPv4; `dig +short AAAA malinina.ca` - новый IPv6 или пусто; через `ns1.digitalocean.com`, `1.1.1.1`, `8.8.8.8`.

## Sealed Secrets: установка, копия ключа, ротация

Решение - ADR-028. Application `deploy/argocd/sealed-secrets.yaml` (контроллер `sealed-secrets-controller` в `kube-system`, `--key-renew-period 0`); открытый сертификат - `deploy/sealed-secrets/pub-cert.pem`; ключи - Secret в `kube-system` с меткой `sealedsecrets.bitnami.com/sealed-secrets-key`.

| Что | Значение |
|---|---|
| Ключи | два: `sealed-secrets-key296td` (2026-11-13, установка) расшифровывает запечатанное до ротации; `sealed-secrets-keylkgms` (2026-12-04, ротация) - им запечатывается новое; перезапуск контроллера ключ не создаёт |
| Сертификат | `pub-cert.pem` нового ключа: действует до 2036-12-01, самоподписанный, SHA-256 `5D:45:94:D9:B5:38:84:F2:17:21:CE:A9:8F:25:A9:66:9C:54:A8:EE:83:6E:D2:54:B3:27:34:85:B6:73:21:D9`; срок сертификата не срок ротации |
| Копия ключа | менеджер паролей владельца (оба ключа, 2026-12-04) |
| `kubeseal` | минорная версия как у контроллера (0.41), Homebrew или релизы апстрима |
| Последняя ротация | 2026-12-04 (SEALED-3): шаги 1-3, перешифровка `kubeseal --re-encrypt` всех четырёх файлов |
| Следующая ротация | не позднее 2027-12-04 (SEALED-3) |

Агент не читает и не пишет `*.pem` (`Read(**/*.pem)` в `.claude/settings.json` закрывает и открытый сертификат): шаг 6 установки и шаг 4 ротации делает владелец, остальное - агент (ADR-005).

### Установка

1. Только чтение: `kubectl -n kube-system get secret -l sealedsecrets.bitnami.com/sealed-secrets-key` - пусто (если ключи есть, контроллер их подхватит: не ставить и сообщить агенту); `kubectl -n kube-system get deploy,svc,sa sealed-secrets-controller` - `NotFound`.
2. Application применяет корень; на кластере без корня - `kubectl apply -n argocd -f deploy/argocd/sealed-secrets.yaml`.
3. `kubectl -n argocd get application sealed-secrets` - `Synced` и `Healthy`; `kubectl -n kube-system rollout status deploy/sealed-secrets-controller`; `kubectl get crd sealedsecrets.bitnami.com`.
4. Автообновление выключено: `kubectl -n kube-system get deploy sealed-secrets-controller -o jsonpath='{.spec.template.spec.containers[0].args}'` содержит `--key-renew-period` и `0`.
5. Ключ один: `kubectl -n kube-system get secret -l sealedsecrets.bitnami.com/sealed-secrets-key --no-headers`; `kubectl -n kube-system rollout restart deploy/sealed-secrets-controller`, `rollout status`, посчитать снова - одна строка. Стало две - сообщить агенту (меняются ADR-028 и порядок копии).
6. Сертификат (владелец): `mkdir -p deploy/sealed-secrets && kubeseal --fetch-cert > deploy/sealed-secrets/pub-cert.pem && openssl x509 -in deploy/sealed-secrets/pub-cert.pem -noout -subject -dates -fingerprint -sha256 && git add deploy/sealed-secrets/pub-cert.pem`; вывод `openssl` можно показать агенту, коммит делает он. Флаги `--controller-*` не нужны.
7. Копия закрытого ключа - **только** в менеджер паролей, не на диск и не в чат: `kubectl -n kube-system get secret -l sealedsecrets.bitnami.com/sealed-secrets-key -o yaml | pbcopy`, вставить в менеджер паролей, затем `pbcopy < /dev/null`. Копия содержит все ключи с меткой.

### Восстановление после потери кластера

Ключи кладутся до первого запечатанного секрета: копию из менеджера паролей - `pbpaste | kubectl apply -f -`, затем `kubectl -n kube-system delete pod -l app.kubernetes.io/name=sealed-secrets`; `kubectl -n kube-system get secret -l sealedsecrets.bitnami.com/sealed-secrets-key` - те же ключи. [не проверено: шаги по README апстрима, на кластере не выполнялись] Копия, снятая до ротации, не расшифрует запечатанное новым ключом: тогда значения перевыпускаются из первоисточников (ADR-028).

### Ротация: раз в год и при подозрении на утечку

При утечке закрытого ключа сначала поменять сами значения (ADR-028 п. 9), иначе новый ключ запечатает скомпрометированные.

1. Число ключей: `kubectl -n kube-system get secret -l sealedsecrets.bitnami.com/sealed-secrets-key --no-headers | wc -l`.
2. Новый ключ (README апстрима, «Early key renewal»): `kubectl -n kube-system set env deploy/sealed-secrets-controller SEALED_SECRETS_KEY_CUTOFF_TIME="$(date -R)"`, `rollout status`; ключей на один больше (2026-12-04: `keylkgms` рядом с `key296td`).
3. `kubectl -n kube-system set env deploy/sealed-secrets-controller SEALED_SECRETS_KEY_CUTOFF_TIME-`, `rollout status`; число ключей не изменилось (старые продолжают расшифровывать).
4. Сертификат (владелец): команда шага 6 установки; закоммитить.
5. Перешифровать. Без открытых значений (так сделано 2026-12-04): `kubeseal --re-encrypt -o json` над каждым `SealedSecret` - контроллер расшифровывает старым ключом и запечатывает новым; в файл возвращаются только строки `encryptedData` (для `deploy/apps/<app>/secrets.yaml` - собрать `SealedSecret` с именем `<app>-secrets`, namespace `bf`); `kubeseal --validate` на каждом. Из первоисточников: приложения - `pnpm secrets:seal` из корня (читает `apps/<app>/.env.production` и `.env.<name>.production`, пишет `deploy/apps/<app>/secrets.yaml`, ADR-028 п. 10, 13); секреты сторонних чартов - `node scripts/seal-secret.ts --env <файл> --name <секрет> --namespace <ns> --out <путь>`: `grafana-env` (ниже, «Секрет Grafana»), `bfdb-monitoring` и `debezium` ([bfdb-postgres.md](bfdb-postgres.md)). Закоммитить.
6. Обновить копию в менеджере паролей (шаг 7 установки), старую запись заменить целиком.
7. Вписать дату в таблицу выше и перенести срок в строке SEALED-3 на год от даты ротации.

## NATS JetStream

Решение - ADR-022. Application `deploy/argocd/nats.yaml` (чарт `nats`, namespace `bf`); адрес клиентов `nats://nats.bf.svc:4222`.

| Что | Значение |
|---|---|
| Состав | StatefulSet `nats` (`nats-0`: `nats`, `reloader`, `prom-exporter` на 7777), Service `nats` (ClusterIP), Deployment `nats-box`, PDB |
| Том | PVC `nats-js-nats-0`, 10Gi, `do-block-storage-retain`, PV в `deploy/volumes/nats-pv.yaml`; бэкапа и снимков нет |
| Стримы | `MAL`, `MAL_CDC`, `CP`, `CP_CDC` из `deploy/nats-streams/streams/*.json`, их приводит к файлам Job `nats-streams` на каждом синке; удалённый файл стрим не удаляет (`nats stream rm` руками) |
| Вход | NetworkPolicy `nats` (ADR-022 п. 8-16): 4222 - поды `malbe`, `cpbe`, `debezium`, `nats-streams`, `nats-box`; 7777 - только namespace `monitoring`; аутентификации нет (ADR-030 п. 22) |

Что держать в голове:

- Потеря тома - потеря непрочитанных событий; повторная выдача строк `domain_event_outbox` в стрим не описана (ADR-022, «Revisit when»). Тома DO шифруются LUKS (документация DO).
- `discard: old`: при переполнении старые события удаляются молча.
- Requests - замер 2026-12-04 без трафика («Мониторинг», «Замеры»); перемерить, когда пойдут события.
- Жёсткость пода через `merge` чарта: `allowPrivilegeEscalation: false`, `drop: [ALL]`, `seccompProfile: RuntimeDefault`, без токена ServiceAccount; `runAsNonRoot` и read-only root не заданы.
- Новый клиент NATS: имя его релиза в список `values` политики в `deploy/argocd/nats.yaml`, слияние (ADR-022 п. 14). Удалённая из values политика остаётся в кластере (`prune: false`): `kubectl -n bf delete networkpolicy nats`.

### Установка

1. Только чтение: `kubectl -n bf get sts,svc,pvc -l app.kubernetes.io/name=nats` - пусто (или PVC уже `Bound` на PV из `volumes`); `kubectl get sc do-block-storage-retain` есть.
2. Application применяет корень; на кластере без корня - `kubectl apply -n argocd -f deploy/argocd/nats.yaml`.
3. `kubectl -n argocd get application nats` - `Synced` и `Healthy`; `kubectl -n bf rollout status sts/nats`; `kubectl -n bf get pods,pvc -l app.kubernetes.io/name=nats` - `nats-0` `3/3 Running`, PVC `Bound`, `nats-box` `Running`. `CrashLoopBackOff`: `kubectl -n bf logs nats-0 -c nats`; вероятно права на том - сообщить агенту, руками не править.
4. JetStream: `kubectl -n bf exec deploy/nats-box -- nats account info` - есть `JetStream Account Information`. Лимит 10 GiB - на сервере (`max_file_store` в ConfigMap `nats-config`); `Storage: Unlimited` у аккаунта `$G` ожидаем.
5. Стримы: `kubectl -n bf logs job/nats-streams` - по строке на стрим; `kubectl -n bf exec deploy/nats-box -- nats stream ls` - `MAL`, `MAL_CDC`, `CP`, `CP_CDC`.
6. Публикация и чтение: `kubectl -n bf exec deploy/nats-box -- nats pub mal.test.smoke hello`, затем `kubectl -n bf exec deploy/nats-box -- nats stream get MAL_CDC --last-for mal.test.smoke`.
7. Перезапуск не теряет данные: `kubectl -n bf delete pod nats-0`, `kubectl -n bf rollout status sts/nats`, повторить `nats stream get` шага 6.
8. Убрать пробу: `kubectl -n bf exec deploy/nats-box -- nats stream purge MAL_CDC --subject mal.test.smoke -f`.

### Проверка доступа (NetworkPolicy)

1. `kubectl -n bf get networkpolicy nats`.
2. Под вне списка не подключается (код выхода не 0): `kubectl -n bf run np-probe --rm -i --restart=Never --image=busybox:1.37 -- nc -z -w 3 nats 4222`.
3. `nats-box` подключается: `kubectl -n bf exec deploy/nats-box -- nats server check connection --server nats://nats:4222`.
4. `kubectl -n bf get pod nats-0` - `Ready`.

### Замеры

2026-12-04, 7 дней данных Prometheus (`max_over_time` рабочей памяти и 5-минутной скорости CPU по контейнерам), без
пользовательского и событийного трафика. Request = максимум с запасом, limits нет (ADR-017 п. 28).

| Контейнер | CPU max (p95) | Память max | Request |
|---|---|---|---|
| prometheus-server | 22m (13m) | 238Mi | 25m / 320Mi |
| grafana | 50m (23m) | 539Mi | 50m / 640Mi |
| kube-state-metrics | 2m | 24Mi | 10m / 32Mi |
| node-exporter | 8m | 25Mi | 10m / 32Mi |
| blackbox-exporter | 2m | 21Mi | 10m / 32Mi |
| postgres-exporter | 9m | 18Mi | 10m / 32Mi |
| traefik (на под) | 8m | 55Mi | 10m / 64Mi |
| nats | 5m | 19Mi | 10m / 32Mi |
| exporter NATS | 2m | 18Mi | 10m / 32Mi |
| debezium | 155m (87m) | 354Mi | 100m / 384Mi, limit 768Mi |

- TSDB: 0,5 ГБ за 15 дней, 11,6 тыс. серий, ~340 сэмплов/с; хранение `15d` / `8GB` и том 10Gi остаются (уменьшить PV нельзя).
- Тома: Prometheus 0,53 из 9,7 GiB, Grafana 0,07, NATS 0,0004.
- Узлы (3 x 1,9 CPU / ~3 ГБ allocatable): requests 0,64-0,85 CPU и 1,1-1,6 ГБ на узел до замера; стек помещается, отбрасывать нечего.
- Запрос: `kubectl -n monitoring port-forward svc/prometheus-server 9090:80`, затем
  `max by (namespace,container) (max_over_time(container_memory_working_set_bytes{container!=""}[7d]))` и
  `max by (namespace,container) (max_over_time(rate(container_cpu_usage_seconds_total{container!=""}[5m])[7d:5m]))`.

### Откат и сопровождение

- Стримы: лимиты и subject - только правкой `deploy/nats-streams/streams/<стрим>.json` и слиянием; `nats stream edit` руками следующая синхронизация вернёт. Агрегат добавляется в subject стрима своего продукта (`MAL` или `CP`) вместе с его первым событием.
- Размер тома, requests, версия: значения в `deploy/argocd/nats.yaml`; чарт и образ (`targetRevision`, `container.image.tag`) одним коммитом, не раньше 7 дней после выхода (ADR-006). Пока под перезапускается, Debezium стоит и слот копит WAL (ADR-021).
- Удаление Application удаляет StatefulSet и Service; PVC и диск остаются и тарифицируются. Удалить совсем: `kubectl -n bf delete pvc nats-js-nats-0`, затем диск в консоли DO или `doctl compute volume delete`; непрочитанные события пропадут - решить до удаления.

## Мониторинг: Prometheus, Grafana, алерты в Telegram

Решение, версии, размеры, пороги и правила - ADR-017 (здесь не повторяются). Application `deploy/argocd/{prometheus,blackbox-exporter,postgres-exporter,grafana}.yaml`; значения `deploy/monitoring/{prometheus,grafana}-values.yaml`; секреты `deploy/monitoring/grafana-secret/`, `deploy/monitoring/bfdb/` (postgres_exporter - [bfdb-postgres.md](bfdb-postgres.md)). Namespace `monitoring` создают сами Application. Тома Prometheus и Grafana - `-retain`, PV в `deploy/volumes/`.

### Доступ

- **Grafana**: `https://log.malinina.ca`, вход только Google, один пользователь (шаг «Первый пользователь»); формы пароля нет.
- **Крайний случай** (Google недоступен или пользователь утерян): пароль администратора из менеджера паролей, только API через порт: `kubectl -n monitoring port-forward svc/grafana 3000:80`, затем `curl -u admin:<пароль> http://127.0.0.1:3000/api/org`. Публичный `/api` тоже принимает этот пароль (ADR-017 п. 22): нигде, кроме этого порта, его не вводить.
- **Prometheus**: `kubectl -n monitoring port-forward svc/prometheus-server 9090:80`, `http://127.0.0.1:9090` (цели - `/targets`).
- **blackbox**: `kubectl -n monitoring port-forward svc/blackbox-exporter 9115:9115`, `http://127.0.0.1:9115/probe?module=tls_expiry&target=malinina.ca:443` (и `cp.malinina.ca:443`).

### Аккаунты владельца

1. **Telegram-бот**: `@BotFather`, `/newbot`, токен в менеджер паролей. Написать боту с аккаунта, куда идут алерты; `chat id` агент берёт из `getUpdates` (в чат токен и id не вставляются, только в `.env` ниже).
2. **Клиент Google OAuth** (Google Cloud Console, «Credentials», «OAuth client ID», Web application): redirect URI ровно `https://log.malinina.ca/login/google`; экран согласия в режиме Testing, единственный тестовый пользователь - владелец. Client ID и secret - в менеджер паролей.
3. **Пароль администратора Grafana**: длинный случайный, в менеджер паролей.

### Секрет Grafana

Корень репозитория, `kubeseal` в `PATH`, сертификат `deploy/sealed-secrets/pub-cert.pem` (ADR-028 п. 7). Файл `deploy/monitoring/.env.grafana.production` не коммитится (`.env.*` в `.gitignore`; неигнорируемый файл скрипт отвергнет):

```
GF_AUTH_GOOGLE_CLIENT_ID=...
GF_AUTH_GOOGLE_CLIENT_SECRET=...
GF_SECURITY_ADMIN_PASSWORD=...
TELEGRAM_BOT_TOKEN=...
TELEGRAM_CHAT_ID=...
```

Значения - по ADR-028 п. 16, 17 (без пустых, без повторов, `#` только в кавычках). Затем:

```
node scripts/seal-secret.ts --env deploy/monitoring/.env.grafana.production --name grafana-env --namespace monitoring --out deploy/monitoring/grafana-secret/grafana-env.yaml
```

- Имя `grafana-env` и namespace `monitoring` не менять: шифртекст привязан к ним, Grafana читает секрет по имени.
- Без каталога `deploy/monitoring/grafana-secret/` Application `grafana` не синхронизируется (нарочно: без секрета Grafana не стартует).
- gitleaks пропускает в этом файле только строки шифртекста kubeseal (`.gitleaks.toml`, ADR-028).
- Смена значения: правка `.env`, повтор команды, коммит, затем `kubectl -n monitoring rollout restart deploy/grafana`.

### Первый пользователь Grafana (после первого синка)

При `allow_sign_up=false` Google пускает только существующего пользователя. Адрес владельца в репозиторий не пишется.

```
kubectl -n monitoring port-forward svc/grafana 3000:80 &
export GF_ADMIN_PASSWORD=<пароль администратора>
export OWNER_EMAIL=<адрес Google владельца>
curl -s -u admin:"$GF_ADMIN_PASSWORD" -H 'Content-Type: application/json' \
  -d "{\"name\":\"owner\",\"email\":\"$OWNER_EMAIL\",\"login\":\"owner\",\"password\":\"$(openssl rand -base64 33)\"}" \
  http://127.0.0.1:3000/api/admin/users
# ответ содержит "id"; дать роль Admin в организации 1:
curl -s -u admin:"$GF_ADMIN_PASSWORD" -X PATCH -H 'Content-Type: application/json' \
  -d '{"role":"Admin"}' http://127.0.0.1:3000/api/orgs/1/users/<id>
```

Пароль пользователя случайный и не нужен. Первый вход - `https://log.malinina.ca`, кнопка Google.

### Проверки после синка

1. `kubectl -n argocd get applications prometheus grafana blackbox-exporter postgres-exporter` - `Synced` и `Healthy`; `kubectl -n monitoring get pods,pvc` - поды `Running`, PVC `Bound`.
2. Данные переживают перезапуск: запомнить в Prometheus `count(up)` и самую раннюю точку (`/graph`, 1 час); `kubectl -n monitoring delete pod -l app.kubernetes.io/name=prometheus,app.kubernetes.io/component=server`; точки старше удаления на месте. У Grafana после удаления пода на месте пользователь, правила, дашборды.
3. `/targets` Prometheus - все `up`; `up == 0` пусто.
4. Сертификат: `(probe_ssl_earliest_cert_expiry - time()) / 86400` около числа дней до 2027-02-09, и сертификат **не самоподписанный**. Иначе проба видит не балансировщик (аннотация `do-loadbalancer-hostname`, ADR-017 п. 12): `curl -v https://malinina.ca` из пода (`kubectl run`) и сравнить с `doctl compute certificate list --format ID,Name,NotAfter,State`.
5. Порт 9100 Traefik не на балансировщике: `kubectl -n traefik get svc traefik` - только 80 и 443; `curl --max-time 5 http://209.38.0.223:9100/metrics` не отвечает.
6. Exporter NATS закрыт для чужих: `kubectl -n default run np-probe --rm -i --restart=Never --image=busybox:1.37 -- nc -z -w 3 nats.bf.svc 7777` - ошибка; тот же `run` в `-n monitoring` - проходит.
7. Telegram: Grafana, «Alerting» -> «Contact points» -> `telegram-owner` -> «Test». Через API (Grafana 13): `GET /apis/notifications.alerting.grafana.app/v1beta1/namespaces/default/receivers/<имя>`, затем `POST .../<имя>/test` с телом `{"integration": <spec.integrations[0] из GET>}` (`secureFields` берёт сохранённый токен). `**Firing**` в сообщении буквально - косметика шаблона по умолчанию.
8. Правила: «Alerting» -> «Alert rules» - все правила ADR-017 п. 18 видны и `Normal`. Срабатывание: временно поднять порог критичного правила сертификата в `deploy/monitoring/grafana-values.yaml` (`lt` 14 -> `lt` 1000), слить, дождаться сообщения, вернуть и слить. [не проверено: срабатывание с пониженным порогом не выполнялось]
9. Вход: `/` -> 302 на `/login`, единственная кнопка Google; чужой аккаунт Google получает отказ; аноним на `/api/user` - 401; четыре заголовка безопасности есть; частые запросы - `429`.

### Откат и сопровождение

- Удаление Application тома не удаляет (`-retain`). Убрать совсем: `kubectl -n monitoring delete pvc <имя>`, затем диск в консоли DO или `doctl compute volume delete`. История метрик и состояние Grafana (пользователи, алерты, молчания) не восстановятся.
- Обновление: `targetRevision` Application, не раньше 7 дней после выхода (ADR-006). kube-state-metrics и node-exporter приходят с чартом `prometheus`.
- Requests и размеры - «Замеры» выше.
- Плагин Business Charts (ADR-017 п. 30) ставится с grafana.com при старте пода. Виджеты пишут «плагин не найден» - `kubectl -n monitoring logs deploy/grafana | grep -i plugin`; чаще всего под не достучался до grafana.com.

## Логи: Loki и Alloy

Решение, срок, лимиты, метки - ADR-016 (здесь не повторяются). Application `deploy/argocd/{loki,alloy}.yaml`; значения
`deploy/monitoring/{loki,alloy}-values.yaml`. Loki - один под `loki-0`, все данные на томе 10Gi `-retain` (PVC
`storage-loki-0`, PV в `deploy/volumes/loki-pv.yaml`); Alloy - одна Deployment, читает логи подов `bf`, `traefik`, `argocd` через API.

### Поиск

Grafana `https://log.malinina.ca` -> «Explore» -> источник `Loki`. Метки: `namespace`, `app`, `container`; остальное -
поля JSON. Примеры:

- `{namespace="bf", app="malbe"} | json | level="error"` - ошибки backend;
- `{namespace="bf"} | json | correlationId="<id>"` - всё по одному запросу (id - из заголовка `x-request-id`).

### Проверки после синка

1. `kubectl -n argocd get applications loki alloy` - `Synced` и `Healthy`; `kubectl -n monitoring get pods,pvc -l app.kubernetes.io/name=loki` - `loki-0` `Running`, PVC `Bound`.
2. `kubectl -n monitoring logs deploy/alloy -c alloy | grep -i error` - пусто.
3. Логи идут: `kubectl get --raw /api/v1/namespaces/monitoring/services/loki:3100/proxy/loki/api/v1/label/namespace/values` - `argocd`, `bf`, `traefik`; `.../loki/api/v1/labels` - только `namespace`, `app`, `container`. В образах Loki и Grafana нет `wget`, `curl`, `df`.
4. При первом старте Alloy читает старые логи подов; записи старше 7 дней Loki отклоняет (`timestamp too old`, 400 в логе Alloy) - разово, не ошибка.

### Откат и сопровождение

- Удаление Application тома не удаляет (`-retain`); убрать совсем - как у Prometheus выше (`storage-loki-0`).
- Обновление: `targetRevision` Application, не раньше 7 дней после выхода (ADR-006).
- Место: Grafana, дашборд с панелью «Хранилище (тома)», PVC `storage-loki-0` (`kubelet_volume_stats_used_bytes`); общий алерт на заполнение томов (ADR-017).

## Обновление кластера вручную

Автообновление выключено: control plane без HA, восстановление не проверено ([recovery.md](recovery.md)); версию меняет человек в окно обслуживания. [не проверено: команды не выполнялись]

1. Раз в месяц: `doctl kubernetes cluster get malinina --format Name,Version` и `doctl kubernetes options versions` - новая патч-версия или конец поддержки; заметки к выпуску DO.
2. Перед: `kubectl get pods -A` без ошибок; решить, что будет с томами NATS, Prometheus, Grafana и Loki при замене узлов (surge, узлы по одному).
3. `doctl kubernetes cluster upgrade malinina --version <версия>`; API кластера может быть недоступен (HA нет), работающие поды живут.
4. После: `kubectl get nodes -o wide` (все `Ready` на новой версии), `kubectl -n argocd get applications`, `helm list -A`.
5. Включение автообновления - отдельная запись (восстановление кластера не отрепетировано).

## Принятые ограничения

| Что | Следствие | Когда пересмотреть |
|---|---|---|
| Control plane без HA, 3 узла без автомасштабирования | сбой control plane останавливает управление, поды живут; узлы при росте не добавятся | при росте нагрузки |
| Автообновление выключено | обновление ручное (раздел выше) | при втором окружении или HA |
| Нет metrics-server | нет `kubectl top` и HPA | при появлении нагрузки |
| TLS на балансировщике | http внутри VPC (ADR-030 п. 6) | ADR-030 |

## Не проверено

- Spaces: бакетов пока нет ([spaces.md](spaces.md)); проверки - при создании (OBS-2, STORAGE-1).
- Первое автопродление сертификата (ожидается около 2027-01-10, на 60-й день 90-дневного сертификата; по документации DO).
- Часовой пояс окна обслуживания.
- Sealed Secrets: восстановление из копии ключа и ротация.
- Мониторинг: срабатывание правила на пониженном пороге; вход владельца через Google и отказ чужому - проверяет владелец в браузере.
- Requests под нагрузкой: замер 2026-12-04 снят без пользовательского и событийного трафика.
- Переезд томов на новый кластер (порядок - [recovery.md](recovery.md), шаг 5; не отрепетирован).

## Diagnose

- Кластер: `doctl kubernetes cluster get malinina`; узлы: `kubectl get nodes -o wide`; поды: `kubectl get pods -A`; Application: `kubectl -n argocd get applications`.
- Вход: `doctl compute load-balancer get 77882fbb-5a96-4620-bacf-549e1dba0bee`, `kubectl -n traefik get svc,pods`, `kubectl -n bf get ingress`.
- Сайт недоступен, по убыванию вероятности: Traefik или его Service (у балансировщика нет здоровых узлов); сертификат или DNS; узлы.
- Мониторинг: `kubectl -n monitoring get pods,pvc,ingress`.
- Логов нет в Grafana, по убыванию вероятности: Alloy (`kubectl -n monitoring logs deploy/alloy -c alloy`, 403 - Role в namespace); Loki (`kubectl -n monitoring logs loki-0 -c loki`, лимит приёма - строки `rate limit`); том полон.
- NATS: `kubectl -n bf get pods,pvc -l app.kubernetes.io/name=nats`; `kubectl -n bf logs nats-0 -c nats`; `kubectl -n bf exec deploy/nats-box -- nats stream info MAL`, `nats server report jetstream`; монитор: `kubectl -n bf port-forward pod/nats-0 8222:8222`, `curl -s localhost:8222/jsz`.

## Rollback

Отката кластера нет: всё идёт через ArgoCD из git (ADR-026), откат - `git revert`. Потеря кластера - [recovery.md](recovery.md).
