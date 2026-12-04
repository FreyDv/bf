# Runbook: ArgoCD

Serves: владелец-оператор и агент, действующий за него. Установка ArgoCD с нуля, вход через Google,
самоуправление из `deploy/argocd/`, выкат приложений и разбор сбоев. Решения - ADR-026 (деплой), ADR-027 (адреса, бот),
ADR-028 (секреты).

Текущее состояние:

- Helm-релиз `argocd` (chart `argo-cd` 10.11.6, app v3.5.6), namespace `argocd`, контекст `kubectl` - `do-tor1-malinina`.
- ArgoCD управляет собой и всеми Application из `deploy/argocd/` (ADR-026 п. 6-13): `root`, `argo-cd`, `sealed-secrets`,
  `traefik`, `volumes`, `nats`, `nats-streams`, `debezium-mal`, `debezium-cp`, `prometheus`, `grafana`, `blackbox-exporter`,
  `postgres-exporter`, `malfe`, `malfbe`, `cpfe`, `cpbe`.
- UI - `https://argocd.malinina.ca`, вход Google, `admin` выключен (раздел «Вход»).
- Снимок кластера - [malinina-kubernetes.md](malinina-kubernetes.md).

## Установка с нуля (bootstrap)

Нужна только для нового кластера (потеря кластера - [recovery.md](recovery.md)); дальше ArgoCD управляется из git
(ADR-026 п. 6). Нужен Helm v4 (AGENTS.md, «Commands»). CRD `applicationsets` (около 1,4 МБ) Helm 4 не ставит, поэтому
CRD ставятся отдельно (ADR-026 п. 9).

1. Namespace: `kubectl create namespace argocd`.
2. Chart: `helm repo add argo https://argoproj.github.io/argo-helm`, затем `helm pull argo/argo-cd --version 10.11.6 --untar`.
3. Только если остался зависший релиз `pending-install`: `helm uninstall argocd -n argocd` (CRD `applications` и
   `appprojects` остаются, у них `helm.sh/resource-policy: keep`).
4. CRD `applicationsets` серверным применением:
   `helm template argocd <каталог chart> -n argocd --show-only templates/crds/crd-applicationset.yaml > crd.yaml`, затем
   `kubectl apply --server-side --force-conflicts -f crd.yaml`. Проверка: у CRD `Established=True`.
5. `helm install argocd <каталог chart> -n argocd -f deploy/argocd/argocd-values.yaml --set crds.install=false --set configs.secret.createSecret=true --wait --timeout 10m`.
   `createSecret=true` только здесь: chart создаёт `argocd-secret`; в файле значений `false`, чтобы самосинк не затирал
   хэш пароля (ADR-026 п. 9).
6. Проверка: `helm -n argocd status argocd` - `deployed`; `kubectl -n argocd get pods` - все `Running`.
7. Почта владельца в RBAC - раздел «Вход»; затем самоуправление - «Первое применение».

## Вход

Решение владельца 2026-12-04 (ADR-027 п. 4): UI на `https://argocd.malinina.ca`, вход только Google (OIDC без Dex,
клиент `argocd` в Google Cloud, секрет - SealedSecret `argocd-google-oidc` в `deploy/argocd/argocd-values.yaml`), `admin`
выключен. Роль `admin` - одна почта владельца; адреса в репозитории нет (ADR-030), он в ключе `policy.owner.csv` ConfigMap
`argocd-rbac-cm`, который самосинк не трогает. Другой Google-аккаунт входит и не видит ничего (`policy.default` пуст).

1. Почта владельца - один раз на кластер (после установки с нуля - тоже):
   `kubectl -n argocd patch cm argocd-rbac-cm --type merge -p '{"data":{"policy.owner.csv":"g, <почта>, role:admin"}}'`.
2. `https://argocd.malinina.ca` -> «Log in via Google».
3. Проверка: `kubectl -n argocd get cm argocd-rbac-cm -o jsonpath='{.data.policy\.owner\.csv}'` - строка на месте;
   `kubectl -n argocd get secret argocd-initial-admin-secret` - `NotFound` (начальный пароль не нужен: `admin` выключен).

Проверено 2026-12-04: `/api/v1/settings` - `oidc: Google`, пароля нет; `/auth/login` ведёт на Google с `redirect_uri`
`https://argocd.malinina.ca/auth/callback`; владелец вошёл и видит все Application; начальный секрет удалён.

Крайний случай (Google недоступен): `kubectl -n argocd patch cm argocd-cm --type merge -p '{"data":{"admin.enabled":"true"}}'`,
`kubectl -n argocd rollout restart deploy/argocd-server`; пароль `admin` - `argocd-initial-admin-secret` или сброс хэша в
`argocd-secret` по документации ArgoCD той же версии `[не проверено]`; вход через `kubectl -n argocd port-forward
svc/argocd-server 8080:80`, `http://localhost:8080`. Затем вернуть `false` (или дождаться синка `argo-cd`).

## Подключение репозитория

Репозиторий `https://github.com/FreyDv/bf` публичный: ArgoCD читает его по HTTPS без учётных данных, Secret с
репозиторием нет (ADR-026, Context). Проверка: `gh repo view FreyDv/bf --json visibility` - `PUBLIC`. Перевод в приватный
требует сначала решить доступ ArgoCD (ADR-026, «Revisit when»).

## Самоуправление из `deploy/argocd/` (ADR-026 п. 6-13)

- `root.yaml` - корень: применяет каждый файл каталога, кроме `argocd-values.yaml` (файл значений). Новый файл
  Application, слитый в `main`, - уже развёртывание.
- `argo-cd.yaml` - сам ArgoCD: релиз `argocd`, значения из `argocd-values.yaml`, поэтому синк принимает существующие
  объекты, а не создаёт второй ArgoCD.
- Корень, `argo-cd` и сторонние чарты: без `prune` и `selfHeal`, без finalizer - удаление Application или файла из git
  объекты не удаляет, удаляет человек (п. 11). Свои чарты (`malfe`, `malfbe`, `cpfe`, `cpbe`, `debezium-mal`, `debezium-cp`, `nats-streams`) - с `prune`
  и `selfHeal` (п. 12).
- Здоровье Application = здоровье, которое оно сообщает (`resource.customizations` в `argocd-values.yaml`): корень ждёт
  `volumes` (волна -1, PV) до `nats`, `prometheus`, `grafana` (ADR-023 п. 8).
- CRD вне Helm и вне синка, `argocd-secret` не рендерится: самосинк не трогает CRD и хэш пароля.

### Первое применение

Для нового кластера, после установки с нуля. Предусловие: `gh repo view FreyDv/bf --json visibility` - `PUBLIC`;
сертификат `malinina-ca` есть в аккаунте DO (синк `traefik` создаёт балансировщик, [malinina-kubernetes.md](malinina-kubernetes.md),
«Миграция ingress»); ключи Sealed Secrets восстановлены ([recovery.md](recovery.md), шаг 4).

1. Только чтение: `kubectl -n argocd get applications`, `kubectl -n argocd get deploy,sts` (запомнить список).
2. `kubectl apply -n argocd -f deploy/argocd/root.yaml -f deploy/argocd/argo-cd.yaml`.
3. Минуты через три: `kubectl -n argocd get applications` - все Application каталога `Synced` и `Healthy`.
4. Второго ArgoCD нет: `kubectl -n argocd get deploy,sts` - те же имена (`argocd-server`, `argocd-repo-server`,
   `argocd-application-controller`, ...), нет новых с префиксом `argo-cd-`; поды `Running`; `helm -n argocd status argocd` - `deployed`.
5. `argocd-secret` на месте, вход Google работает; у `argo-cd` нет расхождений
   (`kubectl -n argocd describe application argo-cd`), особенно по Job `argocd-redis-secret-init` и `argocd-notifications-secret`.
6. `argo-cd` в `OutOfSync` или `Degraded`: ничего не править руками; откат - `kubectl -n argocd delete application argo-cd root`
   (без finalizer объекты остаются), сообщить агенту.

### Обновление и откат ArgoCD

- **Обновление:** версия chart после кулдауна ADR-006 - смена `targetRevision` в `deploy/argocd/argo-cd.yaml` в PR; до
  слияния - шаг 4 установки (CRD) с новым chart. Актуальную версию сверять по релизам апстрима, не по Artifact Hub.
- **`helm upgrade`, `helm rollback`, `helm uninstall` релиза `argocd` запрещены** (ADR-026 п. 10): объекты принадлежат
  ArgoCD, команда Helm разойдётся с git.
- **Откат конфигурации и версии:** `git revert` и слияние в `main`. CRD вне Helm откатом не меняются.

## Выкат приложения: от слияния до пода

Приложение - `deploy/apps/<app>/` (`values.yaml`, `image.yaml`, `secrets.yaml`), общий чарт `deploy/charts/app`,
Application `deploy/argocd/<app>.yaml`, namespace `bf`. Имя Application = каталог `apps/<app>` = релиз Helm (ADR-026 п. 13,
ADR-028 п. 19). Тег образа - ADR-026 п. 14-19.

1. Слияние PR в `main` -> workflow `ci`: job `ci` и `image`, затем `publish` пушит `ghcr.io/freydv/bf-<app>:<SHA>` и проверяет
   анонимный pull (до пяти попыток: GHCR сразу после пуша может ответить `manifest unknown`).
2. Job `tag` (только после успешного `publish`): токен App `bf-tag-bot`, `scripts/commit-image-tag.ts` пишет SHA в
   `deploy/apps/*/image.yaml` и коммитит `chore(deploy): image <короткий SHA>` в `main`.
3. Упал `publish` - тега нет, работает прежняя версия.
4. ArgoCD опрашивает Git (около трёх минут) и катит новый тег.

Коммит тега не запускает `ci` (`paths-ignore`, ADR-026 п. 17); `spec-guard` и `gitleaks` на нём идут, но в `main` не пишут.

Адреса (ADR-027 п. 2): `malfe` - `https://malinina.ca/`, `malfbe` - `https://malinina.ca/api/...`; `cpfe` - `https://cp.malinina.ca/`,
`cpbe` - `https://cp.malinina.ca/api/...` (tRPC - `/api/trpc/<модуль>.<процедура>`). Проверки для `<хост>` = `malinina.ca`, `cp.malinina.ca`:
`curl -s https://<хост>/api/health` - 200; `curl -s https://<хост>/api/trpc/x` - JSON-ошибка tRPC `NOT_FOUND`, а не текстовый
404 Traefik; заголовки - `curl -sI https://<хост>/`.

Откат: `git revert` коммита тега (или правка `image.yaml` на прежний SHA) и слияние в `main`; ArgoCD применит при опросе.
Откатывается образ, не схема БД (ADR-019 п. 1).

Под не поднялся:

- `kubectl -n argocd describe application <app>`: состояние синка, ошибка рендера (файл значений, тег).
- `kubectl -n bf get pods`, `kubectl -n bf describe pod <pod>`, `kubectl -n bf logs deploy/<app>`.
- `ImagePullBackOff`: есть ли образ и публичен ли пакет - `DOCKER_CONFIG=$(mktemp -d) docker pull ghcr.io/freydv/bf-<app>:<SHA>`
  (ADR-025 п. 1, 3). Бот пишет тег только после анонимного pull: значит, ручная правка или пакет закрыли.
- `CrashLoopBackOff`: корневая ФС только на чтение, писать можно только в `/tmp` (ADR-030 п. 19).
- Пробы: HTTP на порт 3000 - backend (`malfbe`, `cpbe`) `/api/health`, frontend (`malfe`, `cpfe`) `/healthz` (`probes.path`, ADR-026 п. 26-29).
- Ingress не отвечает: `kubectl -n bf get ingress`, затем NetworkPolicy (вход только из namespace `traefik`).

## Первый выкат приложения: порядок и проверки

Порядок задаёт чарт `deploy/charts/app` волнами фазы Sync (ADR-026 п. 21-25): `-1` - SealedSecret, ConfigMap CA,
ServiceAccount, Middleware лимита; `0` - Job `<app>-migrate` (хук `Sync`, `BeforeHookCreation`), Service, Ingress,
NetworkPolicy; `1` - Deployment, CronJob.

Секреты и CA (ADR-018 п. 10, 17, 18; ADR-028):

- `pnpm secrets:seal` пишет `deploy/apps/<app>/secrets.yaml` из `apps/<app>/.env.production`. Секрет БД несёт все семь
  `DB_*`; иначе, и без `dbCa.pem` при секрете БД или `migration.enabled`, чарт не рисуется.
- CA: `dbCa.pem` в `deploy/apps/<app>/values.yaml` (`doctl databases get-ca <id>`) -> ConfigMap `<app>-db-ca`, файл
  `/etc/bf/db-ca/ca.crt`, путь в `DB_SSL_CA_FILE`.
- `extraSecrets` подключаются, только если их имя в `envFromSecrets`.
- Смена главного секрета или CA перезапускает Deployment (`checksum/secret`, `checksum/db-ca`); Job читает новый секрет
  со следующего запуска.

Как читать провал:

- **Job упал или превысил `activeDeadlineSeconds`:** синк `Failed`, волна 1 не применена, старый Deployment работает,
  волна -1 остаётся. Причина: `kubectl -n bf logs job/<app>-migrate`, `kubectl -n bf describe job <app>-migrate`.
  Исправление - новый коммит и синк; частично применённую миграцию чинит следующая миграция (ADR-019 п. 1).
- **Под Job в `CreateContainerConfigError`:** нет Secret. `kubectl -n bf get sealedsecret,secret`,
  `kubectl -n bf get events --sort-by=.lastTimestamp`, `kubectl -n kube-system logs deploy/sealed-secrets-controller`.
  Обычная причина - SealedSecret запечатан другим ключом, именем или namespace (строгая область, ADR-028 п. 3, 19).
  Нет файла CA - `kubectl -n bf get configmap`.
- **Хук идёт на каждом синке:** миграция обязана безопасно повторяться (ADR-026 п. 24).

### Проверки владельца на первом выкате

Выполняет агент (ADR-005). Пп. 1-5 проверены на кластере.

1. Синк (`argocd app sync <app>` или автосинк). Во время выката `kubectl -n bf get sealedsecret,secret,configmap` и
   `kubectl -n bf get events`: Secret появился до пода Job, под не завис в `CreateContainerConfigError`; под Job видит
   `/etc/bf/db-ca/ca.crt`; поды Job и Deployment читают `<app>-secrets` (`kubectl -n bf get pod <pod> -o yaml`, `envFrom`).
2. ArgoCD ждёт `Synced` у SealedSecret перед волной 0. Job стартовал раньше Secret - сообщить агенту: нужна своя проверка
   здоровья (ADR-026, «Revisit when»).
3. После синка приложение `Synced` и `Healthy`.
4. Сломанная миграция оставляет прежний Deployment, волна 1 не применяется.
   - **Результат 2026-12-04 (DEPLOY-2):** временное Application `probe`, созданное `kubectl apply` (не через `root`), с чартом из
     `main` и значениями в `spec.source.helm.valuesObject`: образ backend, фиктивный запечатанный секрет `DB_*`, команда
     миграции `node -e "process.exit(0)"`, затем `process.exit(1)` вместе с правкой шаблона Deployment (`env.PROBE_REV`
     1 -> 2). Первый синк `Synced/Healthy`; второй: Job `probe-migrate` `Failed` (`Job has reached the specified backoff
     limit`), автосинк повторил 5 раз и остановился (`Failed`, `retried 5 times`), Deployment не тронут (`generation` 1,
     `PROBE_REV=1`, тот же под), приложение `OutOfSync/Healthy`. Ресурсы без волны (Service, NetworkPolicy - волна 0)
     применяются в том же синке; ждёт только волна 1. Падение самого раннера на ошибочном SQL с откатом файла - в
     `pnpm migrations:test`. Application удалено с `resources-finalizer`, в `bf` ничего не осталось.
5. NetworkPolicy чарта (ADR-030 п. 20, 21) применяет Cilium:
   - политика и метка namespace: `kubectl -n bf get networkpolicy <app> -o yaml`, `kubectl get namespace traefik --show-labels`
     (`kubernetes.io/metadata.name=traefik`);
   - `kubectl -n kube-system exec <под cilium на узле пода приложения> -c cilium-agent -- cilium-dbg endpoint list`: у эндпоинта пода `INGRESS POLICY`
     `Enabled`. `EGRESS POLICY` `Enabled` - это кластерная политика DO `deny-imds-egress` (закрывает метаданные узла), остальной
     выход открыт;
   - под вне списка не подключается: `kubectl -n bf run np-probe --rm -it --restart=Never --image=busybox:1.37 -- wget -qO- -T 3 http://<service>.bf.svc:<port>/` - таймаут;
   - под из `networkPolicy.allowFrom` подключается (нет такого соседа - пропустить и записать);
   - через Traefik отвечает: `curl -sI https://malinina.ca/`; пробы проходят (`kubectl -n bf get pods` - `Ready`).
   - Под вне списка получил ответ - Cilium политику не применяет: сообщить агенту (строка бэклога, не правка чарта вслепую).
     Не проходит через Traefik - сверить метку namespace и `networkPolicy.ingressControllerNamespace`.

## Diagnose

- Состояние: `helm -n argocd status argocd`, `kubectl -n argocd get pods`, `kubectl -n argocd get applications`.
- Не синхронизируется: `kubectl -n argocd describe application <имя>`; логи
  `kubectl -n argocd logs statefulset/argocd-application-controller`, `kubectl -n argocd logs deploy/argocd-repo-server`.
- Упавший Sync-хук держит старую ревизию: после `retried 5 times` автосинк не берёт следующий коммит,
  `status.sync.revision` старый. Запуск на нужный коммит:
  `kubectl -n argocd patch application <app> --type merge -p '{"operation":{"initiatedBy":{"username":"<кто>"},"sync":{"revision":"<полный SHA main>"}}}'`
  (или `argocd app sync <app>`).
- Частые причины: chart или значения расходятся с `deploy/argocd/`; CRD не обновлены перед сменой версии chart.

## Common failures

| Симптом | Причина | Что делать |
|---|---|---|
| `helm install` зависает в `pending-install` | CRD `applicationsets` слишком большой для Helm 4 | шаги 3-5 установки |
| синк `argo-cd` падает на CRD после смены версии chart | CRD вне Helm не обновлены | шаг 4 установки, повторить синк (`helm upgrade` запрещён) |
| Google-вход: `redirect_uri_mismatch` | в клиенте Google нет `https://argocd.malinina.ca/auth/callback` | добавить URI в Google Cloud |
| вход прошёл, приложений не видно | нет `policy.owner.csv` или другая почта | шаг 1 раздела «Вход» |
| `argocd.malinina.ca` отвечает 404 | нет Ingress или Traefik не видит его | `kubectl -n argocd get ingress`, логи Traefik |

## Rollback

- Приложение: `git revert` коммита тега (раздел «Выкат приложения»).
- Конфигурация и сам ArgoCD: `git revert` и слияние в `main`; Helm-откат запрещён.
- Потеря кластера: [recovery.md](recovery.md).

## Не проверено

- Крайний случай: включение `admin` и сброс его пароля.
- Откат `git revert` коммита тега; два слияния подряд (очередь `deploy-tag`, повтор push).
- Хуки chart `argo-cd` при смене его версии.

Связано: [malinina-kubernetes.md](malinina-kubernetes.md), [recovery.md](recovery.md), ADR-006, ADR-018, ADR-019, ADR-023,
ADR-025, ADR-026, ADR-027, ADR-028, ADR-030.
