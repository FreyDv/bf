# ADR-026: Деплой: Helm, ArgoCD, тег образа, порядок выката, пробы

| | |
| --- | --- |
| **Status** | Accepted |
| **Date** | 2026-11-16 |
| **Author** | владелец; агент |
| **Decided by** | владелец (общий чарт, ArgoCD, прямой коммит тега ботом); агент по поручению владельца (самоуправление ArgoCD, волны синка, пробы) |
| **Tags** | deploy, helm, argocd, ci |

## Context
- Приложения монорепо (ADR-008) выкатываются в кластер `malinina` (ADR-023); ArgoCD сверяет кластер с Git.
- Разработчик один; `main` защищён ruleset, бот - единственный обход (ADR-027).
- Репозиторий публичный: ArgoCD читает его по HTTPS без учётных данных.
- В ArgoCD фазы идут PreSync -> Sync -> PostSync, волны упорядочивают ресурсы только внутри фазы; Secret из SealedSecret контроллер создаёт асинхронно.
- Helm 4 не тянет CRD `applicationsets` (около 1,4 МБ): CRD ArgoCD ставятся отдельно.
- Kubernetes-проба шлёт обычный HTTP GET; `/api` на хосте принадлежит backend (ADR-027).

## Options considered
| Развилка | Выбрано | Отклонено и почему |
| --- | --- | --- |
| Где манифесты | `deploy/` в этом репозитории | отдельный GitOps-репозиторий: второй репозиторий со своими правами |
| Чарт | один общий `app` | чарт на приложение: шаблоны копируются и расходятся |
| Доставка тега | прямой коммит бота в `main` | PR с автослиянием: проверки на каждом теге; ArgoCD Image Updater: версия не в Git или новый компонент |
| Значения `argo-cd` | файл в репозитории, второй источник `ref` | inline в Application: две правды с bootstrap |
| Синк инфраструктуры | без `prune` и `selfHeal` | `prune`: ошибка в файле удаляет объект; `selfHeal`: затирает ручную правку |
| Секрет раньше миграции | Job - хук `Sync` на волне 0 | хук `PreSync`: идёт до волны -1; SealedSecret хуком: пересоздаётся на каждом синке; отдельный Application: лишняя структура |
| Эндпоинт здоровья backend | контроллер Nest | tRPC: проба его не вызовет; `@nestjs/terminus`: зависимость ради константы |
| Что проверяет liveness | только жив ли процесс | БД и NATS: чужая недоступность перезапускает здоровый под |

## Decision
### Раскладка и чарт
1. Манифесты в `deploy/`: `charts/app/` - общий чарт; `apps/<app>/values.yaml`, `image.yaml`, `secrets.yaml` (ADR-028); `argocd/` - Application; `sealed-secrets/` - сертификат (ADR-028).
2. Приложение не пишет шаблонов, только значения (образ, порт, env, расписания, пробы, ingress).
3. Хеши главного секрета и CA - в аннотациях Deployment (`checksum/secret`, `checksum/db-ca`): их смена перезапускает поды.
4. Сторонний чарт - Application в `deploy/argocd/` с точной версией (ADR-006); новый компонент кластера приходит со своей записью.
5. Проверка: `pnpm charts` (`helm lint` и `helm template` каждого приложения и каждого Application со сторонним чартом с его значениями) и `pnpm charts:test` - в pre-commit на staged `deploy/`, в CI при изменении `deploy/` или скриптов деплоя и на каждом push в `main`. Helm - локальное требование.
### ArgoCD
6. ArgoCD ставится руками один раз (bootstrap, `docs/runbooks/argocd.md`), дальше управляет собой и всем из `deploy/argocd/`.
7. Корень `deploy/argocd/root.yaml`: `https://github.com/FreyDv/bf`, `main`, `deploy/argocd`, без рекурсии, `exclude: "{argocd-values.yaml}"`; новый файл Application в каталоге - уже развёртывание.
8. `deploy/argocd/argo-cd.yaml`: chart `argo-cd` 10.11.6 и второй источник `ref: values`; значения только из `argocd-values.yaml` (его же читает bootstrap); `releaseName: argocd`, namespace `argocd`.
9. `argocd-values.yaml`: `crds.install: false` (CRD - ручной шаг при bootstrap и перед каждым обновлением chart), `configs.secret.createSecret: false` (bootstrap ставит `true` в командной строке).
10. `helm upgrade`, `rollback`, `uninstall` релиза `argocd` запрещены: обновление - `targetRevision` в git плюс шаг CRD, откат - `git revert`.
11. Корень, `argo-cd` и Application сторонних чартов: `automated`, `prune: false`, без `selfHeal`, `ServerSideApply=true`, без `resources-finalizer`; удалённый файл Application объект не удаляет, его удаляет человек.
12. Application своих чартов (`malfe`, `malbe`, `cpfe`, `cpbe`, `debezium-mal`, `debezium-cp`, `nats-streams`): `prune: true`, `selfHeal: true` - приложение целиком описано в `deploy/`, ручная правка в кластере - дрейф.
13. Application приложения: имя = каталог `apps/<app>` = `deploy/apps/<app>` = релиз Helm (строгая область секретов, ADR-028); namespace `bf`; `valueFiles` по порядку `values.yaml`, `image.yaml`, `secrets.yaml`, `ignoreMissingValueFiles: true`.
### Тег образа
14. После `publish` (ADR-025) job `tag` в `.github/workflows/ci.yml` пишет SHA во все `deploy/apps/*/image.yaml` (`scripts/commit-image-tag.ts`) и коммитит прямо в `main`; этот коммит - выкат, ArgoCD узнаёт о нём опросом Git.
15. Коммитит GitHub App `bf-tag-bot` (ADR-027); коммит меняет только `image.yaml` (иной diff - отказ), перед коммитом `helm template` каждого приложения.
16. Job под `concurrency: deploy-tag` без отмены; отклонённый push - до 3 попыток заново на свежем `main`; тег никогда не откатывается на более старый коммит.
17. Триггер `push` в `ci.yml` игнорирует `deploy/apps/*/image.yaml` (`paths-ignore`): иначе петля `ci` -> `publish` -> новый тег.
18. Откат - `git revert` коммита с тегом; схема БД только вперёд (ADR-019).
19. ArgoCD Image Updater не используется.
### Миграции и порядок синка
20. Миграции на проде применяет Job чарта (`migration.enabled`) в кластере, секреты БД кластер не покидают; что запускает Job - ADR-019; агент и CI в боевую БД не пишут (ADR-005).
21. Job - хук `Sync`, волна `0`, `hook-delete-policy: BeforeHookCreation`; `PreSync` не используется.
22. Волны чарта `app`: `-1` - SealedSecret, ConfigMap CA, ServiceAccount, Middleware лимита; `0` (без аннотации) - Job, Service, Ingress, NetworkPolicy; `1` - Deployment, CronJob. Новый ресурс чарта берёт волну по этой схеме.
23. Упавший или просроченный (`activeDeadlineSeconds`) Job останавливает синк: волна 1 не применяется, работает старая версия, волна -1 остаётся.
24. Хук идёт на каждом синке: команда миграции обязана безопасно повторяться.
25. Ожидание расшифровки SealedSecret - встроенная проверка здоровья ArgoCD; своей не добавлять.
### Здоровье и пробы
26. Backend (`malbe`, `cpbe`): `GET /api/health` -> 200 и `{"status":"ok"}`; контроллер Nest `packages/health/src/queries/check-liveness/check-liveness.controller.ts` (`@bf/health`, ADR-008 п. 7), без query и handler; префикс `/api` ставит `configureApp` (`@bf/nest-bootstrap`).
27. Пакет `@bf/health` технический: то же отступление от STR-1, STR-9, PRG-1, что у `@bf/logging` (ADR-016); остальные правила действуют; третий технический модуль - новая запись.
28. Frontend (`malfe`, `cpfe`): `GET /healthz` -> 200, `text/plain`, `ok`; вне `/api`. Обработчик - `packages/next-health/src/healthz.ts` (`@bf/next-health`, ADR-008 п. 8); `apps/<app>/app/healthz/route.ts` его реэкспортирует и держит литерал `dynamic = 'force-dynamic'`: `next build` отказывает реэкспорту segment config.
29. `probes.path` в значениях приложения даёт `httpGet` на порт `http` (3000) для readiness и liveness; без пути - `tcpSocket`.
30. Проба отвечает только «процесс жив»: без версии, хоста, проверок БД и NATS.
31. Access-лог не пишет запись ровно для `/api/health`; прочий шум - OBS-2.
32. Readiness с проверкой БД - отдельный путь, когда backend зависит от БД; liveness остаётся без внешних проверок. Не построено.

## Consequences
- Плюс: один PR на код и деплой; версия в проде читается из `image.yaml`; откат - revert коммита.
- Плюс: упавшая миграция не раскатывается; секрет и ServiceAccount существуют до Job.
- Минус: история `main` полна коммитов тегов; коммит бота идёт без проверок, страхуют `helm template` и проверка diff в job.
- Минус: `targetRevision: main` - слияние сразу применяется к самому ArgoCD.
- Минус: без `prune` удалённый инфраструктурный Application оставляет объект; без `selfHeal` ручной дрейф живёт, пока его не заметят.
- Минус: хук `Sync` запускается на каждом синке, и при смене одной конфигурации.
- Минус: константная проба не показывает, что backend может работать с БД (п. 32).
- Минус: путь `/api/health` повторён в контроллере и в фильтре лога.

## Confirmation
- `pnpm charts` и `pnpm charts:test` (`scripts/charts-check.ts`, `scripts/charts.test.ts`: «orders the first rollout», пробы, самоуправление ArgoCD, Application приложений), шаг `Helm chart` в `.github/workflows/ci.yml`, `lefthook.yml`.
- `pnpm image:tag:test` (`scripts/commit-image-tag.test.ts`).
- `packages/health/src/queries/check-liveness/check-liveness.controller.test.ts`, `packages/nest-bootstrap/src/shell.module.test.ts`, `packages/logging/src/infrastructure/logging.setup.test.ts` (расхождение путей), `apps/<be>/src/app.module.test.ts` (`<be>` - `malbe`, `cpbe`), `packages/next-health/src/healthz.test.ts`; `pnpm deps`.
- На кластере - `docs/runbooks/argocd.md`, «Первый выкат приложения»; остановка синка сломанной миграцией - там же, п. 4 проверок первого выката (DEPLOY-2, 2026-12-04).

## Revisit when
- Появляется второе окружение или второй разработчик: PR с автослиянием вместо прямого коммита, продвижение версии.
- Коммиты тегов мешают в истории `main`: отдельный GitOps-репозиторий.
- Бот закоммитил сломанный тег в прод.
- Кластер показал, что волна не ждёт расшифровки SealedSecret: своя проверка здоровья.
- Миграции нужно идти независимо от синка.
- Репозиторий стал приватным: доступ ArgoCD с учётными данными.
- У backend появилась зависимость, без которой он не должен принимать трафик (п. 32).
- ArgoCD меняет семантику фаз, волн или хуков.

## Related
- ADR-005, ADR-006, ADR-008, ADR-016, ADR-019, ADR-023, ADR-024, ADR-025, ADR-027, ADR-028.
- `docs/runbooks/argocd.md`; backlog OBS-2, архив DEPLOY-2.
