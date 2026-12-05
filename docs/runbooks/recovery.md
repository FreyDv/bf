# Runbook: восстановление после потери кластера malinina

Serves: владелец-оператор и агент, действующий за него. Порядок действий, если кластер `malinina` потерян целиком
(ADR-023 п. 4).

**Порядок целиком не выполнялся ни разу**; репетиции не будет (владелец 2026-12-04). Команды запускает владелец: живой кластер, DNS и облачный
аккаунт агент не трогает.

## Границы

Только потеря кластера `malinina` (удалён, не поднимается, повреждён).

| Что | Статус |
|---|---|
| `bfdb` | отдельный управляемый ресурс, переживает потерю кластера; нужно перенацелить доверенные источники (шаг 2). Восстановление из бэкапа - не здесь; бэкапы 7 дней и PITR ([bfdb-postgres.md](bfdb-postgres.md), Rollback), восстановление не репетировалось |
| Spaces | потеря бакета или ключей - вне границы; шифрования бакета и версий нет ([spaces.md](spaces.md), «Не заявлено»); ключи - [spaces.md](spaces.md) |
| Аккаунт DO целиком (проект, домен, сертификат, `bfdb`) | вне границы, порядка нет |
| RPO и RTO | `bfdb`: RPO до 5 минут (WAL, PITR 7 дней), RTO не измерен; тома и Spaces - без копий |

Вне кластера и нужно для восстановления: репозиторий (публичный, GitHub); менеджер паролей владельца (копия закрытого
ключа Sealed Secrets, Full-access ключ Spaces, почта владельца в `argocd-rbac-cm`, ArgoCD); образы в GHCR (ADR-025); зона DNS `malinina.ca` и
сертификат `malinina-ca` в аккаунте DO; `bfdb`; Spaces; диски DO томов NATS, Prometheus, Grafana, Loki (Retain, ADR-023 п. 6).

## Порядок

У нового кластера новый id (старый - `6269b383-1fee-4f12-b7b2-6b49f4264c26`); от него зависят шаги 2 и 6.

### 1. Кластер и пул

Параметры - [malinina-kubernetes.md](malinina-kubernetes.md), «Снимок»: `malinina`, `tor1`, VPC `default-tor1`, пул
`pool-frei` 3 x `s-2vcpu-4gb` без автомасштабирования, control plane без HA, автообновление выключено, surge включено, окно
обслуживания ежедневно с 03:00. Версия - ближайшая к `1.37.0-do.2` из `doctl kubernetes options versions`.

1. Команда `[не проверено]` (флаги сверить с `doctl kubernetes cluster create --help`):
   `doctl kubernetes cluster create malinina --region tor1 --version <версия> --vpc-uuid <id VPC из doctl vpcs list> --node-pool "name=pool-frei;size=s-2vcpu-4gb;count=3" --auto-upgrade=false --surge-upgrade=true --maintenance-window "any=03:00"`.
2. `doctl kubernetes cluster kubeconfig save <новый id>`.
3. Проверка: `kubectl config current-context` - `do-tor1-malinina`; `kubectl get nodes` - 3 узла `Ready`.

### 2. Доверенные источники `bfdb`

Без этого шага поды не подключатся к базе: правило `k8s` в firewall базы указывает на старый id кластера.

1. `BF_DB_ID=f74f65e6-0691-4550-bdad-a9fa5e108bc1 BF_K8S_ID=<новый id> sh scripts/db-allow-me.sh --force` (оставляет два правила:
   кластер и адрес ноутбука; [bfdb-postgres.md](bfdb-postgres.md), «Доступ с ноутбука»).
2. Проверка: `doctl databases firewalls list f74f65e6-0691-4550-bdad-a9fa5e108bc1` - `k8s` с новым id и `ip_addr`.

### 3. ArgoCD

[argocd.md](argocd.md), «Установка с нуля», затем там же «Вход» (почта владельца в RBAC). Репозиторий подключать не нужно.

### 4. Sealed Secrets

1. `kubectl apply -n argocd -f deploy/argocd/sealed-secrets.yaml`, дождаться контроллера.
2. **До первого запечатанного секрета** вернуть ключи из менеджера паролей и перезапустить контроллер:
   [malinina-kubernetes.md](malinina-kubernetes.md), «Sealed Secrets», «Восстановление после потери кластера».
3. Копии нет или она снята до ротации: значения перевыпускаются из первоисточников (ADR-028 п. 9), ключи Spaces -
   [spaces.md](spaces.md), «Создать ключ приложения».

### 5. Приложения платформы

1. Предусловие для `debezium-mal` и `debezium-cp`: слоты репликации `mal_slot`, `cp_slot` на `bfdb` пережили кластер и копит WAL без предела, пока коннектора нет -
   проверить его ([bfdb-postgres.md](bfdb-postgres.md), Diagnose).
2. Корень применяется руками один раз: [argocd.md](argocd.md), «Первое применение». Остальные Application приходят из
   `deploy/argocd/` сами (ADR-026 п. 6, 7).

| Application | Что важно при восстановлении |
|---|---|
| `volumes` | волна -1: PV из `deploy/volumes/` подключают старые диски DO NATS, Prometheus, Grafana, а не создают пустые (ADR-023 п. 6-8). Диск подключается к одной машине. Порядок, если старый кластер жив: `kubectl -n bf scale sts nats --replicas=0`, `kubectl -n monitoring scale deploy prometheus-server grafana --replicas=0`; `doctl compute volume list` - у трёх дисков пустой `Droplet IDs`; затем корень на новом кластере, `kubectl get pv` - три `Bound`. Старый кластер удалять без `--dangerous` (с ним DO удалит и тома). Не отрепетировано (владелец 2026-12-04) |
| `nats`, `nats-streams` | стримы `MAL`, `MAL_CDC`, `CP`, `CP_CDC` создаёт Job `nats-streams` из `deploy/nats-streams/streams/` ([malinina-kubernetes.md](malinina-kubernetes.md), «NATS JetStream») |
| `debezium-mal`, `debezium-cp` | каждый продолжает со своего слота на `bfdb` (шаг 1) |
| `prometheus`, `grafana` | данные на старых дисках; первый пользователь Grafana - [malinina-kubernetes.md](malinina-kubernetes.md), «Мониторинг» |
| `malfe`, `malbe`, `cpfe`, `cpbe` | у `malbe` и `cpbe` Job миграций перед Deployment; секреты расшифрует восстановленный ключ (шаг 4) |
| `loki`, `alloy` | логи на старом диске Loki, если его PV в `deploy/volumes/`; иначе Loki начнёт с пустого тома |

### 6. Балансировщик, сертификат, DNS

Application `traefik` создаёт **новый** балансировщик DO (`REGIONAL`) с новым IP; сертификат `malinina-ca` указан в
аннотации Service по имени и должен быть в аккаунте DO до синка.

Затем шаги 5-8 раздела «Миграция ingress» в [malinina-kubernetes.md](malinina-kubernetes.md): новый IP, проверка
`curl --resolve`, записи A и AAAA (лишние, добавленные DO, удалить; `--record-ttl` указывать всегда), ожидание TTL. Находки
прошлой миграции - там же, «Вход в кластер».

### 7. Проверка

- `kubectl -n argocd get applications`: все `Synced` и `Healthy`.
- Для `malinina.ca` и `cp.malinina.ca`: `curl -sI https://<хост>/` - страница frontend с заголовками ADR-027 п. 10; `curl -s https://<хост>/api/health` - 200.
- Оставшиеся платные ресурсы старого кластера: балансировщик (`doctl compute load-balancer list`; удаляется ли он с кластером -
  `[не проверено]`), тома (`doctl compute volume list`), правила firewall базы.

## Проверки после восстановления

1. Сертификат, зона и база живут независимо от кластера: `doctl compute certificate list --format ID,Name,Type,NotAfter,State`,
   `doctl compute domain list`, `doctl databases get f74f65e6-0691-4550-bdad-a9fa5e108bc1` `[не проверено]`: что сертификат
   переживает удаление кластера. Сертификат DO продлевает сам ([malinina-kubernetes.md](malinina-kubernetes.md), таблица).
2. Команду шага 1 сверить с `--help` и с `doctl kubernetes cluster get malinina` (версия, пул, окно).

Связано: [malinina-kubernetes.md](malinina-kubernetes.md), [bfdb-postgres.md](bfdb-postgres.md), [argocd.md](argocd.md),
[spaces.md](spaces.md), ADR-023, ADR-026, ADR-027, ADR-028.
