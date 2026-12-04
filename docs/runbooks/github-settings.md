# Runbook: настройки репозитория на GitHub

Serves: владелец и агент, действующий за него. Настройки живут на GitHub, не в git, поэтому записаны здесь (R3). Правки
настроек и секретов делает владелец; агент только читает (`gh api` GET). Решения: ADR-003 (слияние), ADR-025 (образы),
ADR-027 п. 14-16 (бот и ruleset), ADR-030 (безопасность).

## Diagnose

- Слияние: `gh api repos/FreyDv/bf --jq '[.allow_squash_merge,.allow_merge_commit,.allow_rebase_merge,.delete_branch_on_merge]'` -> `[true,false,false,true]`
- Правила на `main`: `gh api repos/FreyDv/bf/rules/branches/main --jq '[.[].type]'` -> `["deletion","non_fast_forward","pull_request","required_status_checks"]`, все из ruleset `27295423`
- Ruleset: `gh api repos/FreyDv/bf/rulesets/27295423 --jq '{enforcement, bypass_actors, checks: [.rules[] | select(.type=="required_status_checks") | .parameters.required_status_checks[].context]}'` -> `active`; в `bypass_actors` один `Integration` `5766167` (`bf-tag-bot`), режим `always`; `checks` - `ci`, `image`, `spec-guard`, `secret scan`
- Классической защиты нет: `gh api repos/FreyDv/bf/branches/main/protection` -> 404 `Branch not protected`
- Секреты Actions: `gh api repos/FreyDv/bf/actions/secrets --jq '[.secrets[].name]'` -> `["BOT_APP_PRIVATE_KEY","BOT_CLIENT_ID"]` (значения не читаются)
- Пакеты образов публичны: `DOCKER_CONFIG=$(mktemp -d) docker pull ghcr.io/freydv/bf-<app>:<тег из deploy/apps/<app>/image.yaml>` без входа проходит. `gh api users/FreyDv/packages/container/bf-<app> --jq .visibility` -> `public` требует токен со scope `read:packages` (`gh auth refresh -s read:packages`)
- Установка App видна только на github.com/settings/installations (токен `gh` её не показывает)

## Ожидаемое состояние

| Что | Значение | Откуда |
|---|---|---|
| Способ слияния | только squash; ветка удаляется после слияния | ADR-003 п. 3 |
| Ruleset `main` (id `27295423`) | PR обязателен, 0 одобрений, в PR разрешён только squash; force-push и удаление `main` запрещены; классической защиты нет | ADR-027 п. 16 |
| Обязательные проверки | `ci`, `image` (`ci.yml`), `spec-guard` (`spec-guard.yml`), `secret scan` (job `gitleaks` в `gitleaks.yml`); без «up to date» (`strict: false`) | ADR-027 п. 16; `strict` - решение владельца |
| Обход правил | только App `bf-tag-bot` (`5766167`), режим `always`; людей и админа в списке нет | ADR-027 п. 16 |
| GitHub App `bf-tag-bot` | установлен только на `bf`; только Contents read and write (Metadata read-only); webhook выключен; копия ключа в менеджере паролей владельца | ADR-027 п. 14, 15 |
| Пакеты `ghcr.io/freydv/bf-malfe`, `bf-malfbe`, `bf-cpfe`, `bf-cpbe` | публичные, без pull-секрета в кластере; старые `bf-backend`, `bf-frontend` - удалить после перехода | ADR-025 п. 1, 3 |

Имя проверки - имя job, а при заданном `name` - оно. Переименовал job - обнови ruleset, иначе PR зависнет в ожидании
несуществующей проверки. Job `publish` обязательным не делают: на PR его нет.

## Добавить или переименовать обязательную проверку

Проверку можно выбрать, только если её job отработал хотя бы на одном PR за последнюю неделю.

1. Settings -> Rules -> Rulesets -> `main`.
2. «Require status checks to pass» -> Add checks -> имя -> строка с источником GitHub Actions.
3. Save changes.
4. Проверка - команда «Ruleset» из Diagnose.

## Сделать пакет образа публичным

Для нового приложения: его пакет `bf-<app>` создаётся при первой публикации приватным, шаг «Pull the images anonymously» job
`publish` красный - это ожидаемо (ADR-025 п. 1).

1. github.com/FreyDv -> Packages -> пакет -> Package settings.
2. Danger Zone -> Change package visibility -> Public -> ввести имя пакета -> подтвердить.
3. Actions -> красный run `ci` на `main` -> Re-run failed jobs: анонимный pull проходит.
4. Проверка - команда из Diagnose.

## Безопасность репозитория (ADR-030)

| Что | Нужно | Проверка |
|---|---|---|
| Private vulnerability reporting | выключен (ADR-030 п. 17) | `gh api repos/FreyDv/bf/private-vulnerability-reporting` -> `{"enabled":false}` |
| Dependabot alerts | выключены (ADR-030 п. 10) | `gh api -i repos/FreyDv/bf/vulnerability-alerts` -> 404 |
| Dependabot security и version updates | выключены (ADR-030 п. 10) | `gh api repos/FreyDv/bf --jq '.security_and_analysis.dependabot_security_updates.status'` -> `disabled` |
| Токен Actions по умолчанию | read-only, без одобрения PR | `gh api repos/FreyDv/bf/actions/permissions/workflow` -> `{"default_workflow_permissions":"read","can_approve_pull_request_reviews":false}` |
| Workflow от первых контрибьюторов | требует одобрения | `gh api repos/FreyDv/bf/actions/permissions/fork-pr-contributor-approval` -> `first_time_contributors` |
| Secret scanning и push protection | включены (ADR-030 п. 2) | `gh api repos/FreyDv/bf --jq '.security_and_analysis'` |

Канал отчётов об уязвимостях - issue `security contact` (`SECURITY.md`).

## Бот для коммита тега: GitHub App и ruleset

Процедура для пересоздания (новый App, потерянный ruleset). Цель: App - единственный, кто обходит правила `main`, и
коммитит только `deploy/apps/<app>/image.yaml` (ADR-026 п. 14-17). **Порядок: сначала ruleset, потом снять классическую
защиту**, иначе между шагами `main` останется без обязательных проверок.

1. **GitHub App.** Settings -> Developer settings -> GitHub Apps -> New GitHub App: имя `bf-tag-bot`; Webhook - снять Active;
   Repository permissions - только Contents: Read and write; Where can this GitHub App be installed - Only on this account.
   Create. Записать Client ID (начинается с `Iv`, не числовой App ID), затем Generate a private key (скачается `.pem`).
2. **Установка.** App -> Install App -> `FreyDv` -> Only select repositories -> `bf`.
3. **Секреты Actions** (Settings -> Secrets and variables -> Actions -> New repository secret): `BOT_CLIENT_ID` - Client ID;
   `BOT_APP_PRIVATE_KEY` - содержимое `.pem`. Копию ключа - в менеджер паролей, файл с диска удалить; в репозиторий и чат
   ключ не попадает.
4. **Ruleset.** Settings -> Rules -> Rulesets -> New branch ruleset: имя `main`; Enforcement - Active; Bypass list - App
   `bf-tag-bot`, Always (больше никого); Target - Include default branch; правила: Restrict deletions, Block force pushes,
   Require a pull request (0 одобрений, только Squash), Require status checks - `ci`, `image`, `spec-guard`, `secret scan`
   (без «Require branches to be up to date»). Create.
   Через API: `gh api -X POST repos/FreyDv/bf/rulesets --input ruleset.json`, где `ruleset.json` -
   `{"name":"main","target":"branch","enforcement":"active","bypass_actors":[{"actor_id":<App ID>,"actor_type":"Integration","bypass_mode":"always"}],"conditions":{"ref_name":{"include":["~DEFAULT_BRANCH"],"exclude":[]}},"rules":[{"type":"deletion"},{"type":"non_fast_forward"},{"type":"pull_request","parameters":{"required_approving_review_count":0,"dismiss_stale_reviews_on_push":false,"require_code_owner_review":false,"require_last_push_approval":false,"required_review_thread_resolution":false,"allowed_merge_methods":["squash"]}},{"type":"required_status_checks","parameters":{"strict_required_status_checks_policy":false,"required_status_checks":[{"context":"ci"},{"context":"image"},{"context":"spec-guard"},{"context":"secret scan"}]}}]}`.
5. **Проверка ruleset:** `gh api repos/FreyDv/bf/rulesets --jq '.[] | {id,name,enforcement}'`, затем команда «Ruleset» из
   Diagnose с новым id: один `Integration` в `bypass_actors`, четыре проверки. Новый id записать сюда.
6. **Снять классическую защиту** (если есть; она блокирует бота): `gh api -X DELETE repos/FreyDv/bf/branches/main/protection`.
   Проверка - команды «Классической защиты нет» и «Правила на `main`» из Diagnose.
7. **Проверка боем:** следующий коммит тега от `bf-tag-bot[bot]` проходит в `main`, `ci` на нём не стартует (`paths-ignore`,
   ADR-026 п. 17). Прямой push человека в `main` отклоняется с `GH013: Repository rule violations` `[не проверено]`.

## Common failures

| Симптом | Причина | Что делать |
|---|---|---|
| PR вечно ждёт проверку | в ruleset имя, которого нет в workflow | поправить список обязательных проверок |
| `publish` красный на «Pull the images anonymously» | пакет приватный (первая публикация) | раздел «Сделать пакет образа публичным» |
| `publish` красный на «Scan ... for secrets» | в слоях образа секрет; образ не отправлен | убрать секрет из сборки (ADR-025, ADR-028), ротировать, если он настоящий |
| Нужно срочно залить в `main` в обход | людей в списке обхода нет | ruleset `main` -> Enforcement `Disabled`, залить, вернуть `Active`; причину записать в PR |
| Push бота отклонён `GH013: Repository rule violations` | App не в списке обхода или осталась классическая защита | шаги 4-6 раздела «Бот для коммита тега» |
## Rollback

- Выключить ruleset: ruleset `main` -> Enforcement `Disabled` (вернуть - `Active`). Удалённый ruleset - шаг 4 раздела «Бот
  для коммита тега».
- Вернуться к классической защите: сначала настройки таблицы «Ожидаемое состояние» в Settings -> Branches, потом выключить
  ruleset (в обратном порядке `main` останется без проверок). Бот после этого коммитить не сможет (ADR-027 п. 16).
- Отозвать бота: App -> Private keys -> удалить ключ; удалить секреты `BOT_CLIENT_ID` и `BOT_APP_PRIVATE_KEY`.
