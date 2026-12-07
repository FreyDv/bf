# Бэклог

> Единый упорядоченный список работы, которую репозиторий ещё должен сам себе. Markdown и agent-first; совместим с [Backlog.md](https://github.com/MrLesk/Backlog.md). Внешнего трекера нет.

## Alignment scope (выравнивание по стандарту)

Артефакт Gate 5: число, по которому владелец решает go/no-go. Считается только работа выравнивания (спеки, решения, гарды); каркас и инфраструктура - продуктовая работа.

```
Alignment scope for this repo -> standard@1.0.19
  specs to write / raise to buildable .........  1
  decisions to record or confirm (ADR/BDR) ....  0
  drift to reconcile ..........................  0
  guards / structure to install ...............  0
  ---------------------------------------------
  1 task to full alignment
```

- Число: спека - SPEC-1; решений и гардов нет. Роль-владелец - в строке id.
- `drift 0` при ненулевом числе - не противоречие: дрейф меряет то, что стандарт проверяет механически, число - остальное.

## Order

- Вверху - следующее. Владелец 2026-11-12: сначала инфраструктура до прода, продуктовые вопросы - после.
- Эпики по порядку: открытые решения -> гарды -> каркас -> кластер -> продукт -> события (CDC); пустой эпик не показан.
- Строка опирается только на строки выше; `blocked:<id>` называет, чего она ждёт.
- Формат строки - [стандарт](standards/vendor/repository-standards-core/standard/docs/backlog.md).

## Epic: Каркас монорепо

| id | title | cap | persona | owner | assignee | size | why | source | DoD | status |
|----|-------|-----|---------|-------|----------|------|-----|--------|-----|--------|
| QUERY-3 | Enum клиента в `packages/contracts`: раскладка и тест соответствия значений (QRY-20) | - | Maintainer (internal) | dev |  | S | QRY-20 называет `packages/contracts/<module>/`, а в пакете плоский `src/` и клиентских enum нет; раскладку выбирают на первом настоящем enum (ADR-014 п. 3) | decision: ADR-014 | раскладка выбрана (другой путь - правка QRY-20 и ADR-014); на первом клиентском enum есть тест равенства значений enum домена и контракта; `oneOf(Enum)` берёт enum из `@bf/contracts` | blocked:SPEC-1 |
| DBSEC-4 | Критичные команды: пометка и `SET LOCAL synchronous_commit = on` в `TransactionManager` | - | Maintainer (internal) | dev |  | S | ADR-018 п. 21-23 решил слой и список, механизма нет; `TransactionManager` (ADR-020) есть в `@bf/database` (`packages/database`), пометки критичной команды и `SET LOCAL` в нём нет; AUTH-3 ждёт пометку | decision: ADR-018 | форма пометки выбрана (если меняет контракт команды в shared kernel - правка ADR, APP-6, ENF-4), решено, критична ли транзакция, где in-process обработчик (APP-13) меняет критичный агрегат; `SET LOCAL` первым оператором только в infrastructure (APP-1, DEP-3); тест на тестовой базе: `SHOW synchronous_commit` внутри критичной транзакции `on`, вне - `off` (TST-2, TST-3); команды ADR-018 п. 23 помечены в своих спеках; после серии неудачных входов в транзакции входа `on`, строк в `app.deo` нет (ADR-031, Confirmation); замер fsync (ADR-023 п. 12); `pnpm deps` зелёный | todo |
| DBSEC-8 | Страж SSL при старте: production не запускается ниже `verify-full` | - | Maintainer (internal) | dev |  | S | ADR-018 п. 8; `malbe` и `cpbe` ещё не подключаются к БД, страж приходит с первым подключением; ошибка конфигурации - падение при старте (ERR-3) | decision: ADR-018 | при `NODE_ENV=production` приложение и раннер миграций (`apps/<backend>/scripts/migrate.ts`, уже ходит в `bfdb`) не стартуют, если режим из `DB_SSL_MODE` (через `@bf/db-utils`) или опции драйвера слабее `verify-full` либо нет CA из `DB_SSL_CA_FILE`; локально и в CI без SSL стартует; тест на оба исхода; семантика режима драйвера `pg` проверена и записана | todo |
| OUTBOX-1 | Мониторинг размера и уборка outbox `app.deo` в `mal` и `cp` | - | Maintainer (internal) | architect |  | S | `deo` только дописывается (ADR-021 п. 7), с `customer-access` в `cp` пишут каждый вход и регистрация; без уборки таблица растёт без предела, а размер никто не видит; владелец 2026-12-06 отложил мониторинг в бэклог (ADR-020 п. 15) | decision: ADR-020 п. 15, ADR-021 п. 7; asked: owner 2026-12-06 | решено и записано в ADR-021 (п. 7 «новое решение»): когда строка `deo` может быть удалена (после публикации Debezium, по возрасту) и кто удаляет; метрика размера `deo` по базе и алерт в `deploy/monitoring/`; уборка работает на `cp_test` в тесте и на кластере | todo |

## Epic: Кластер и деплой

| id | title | cap | persona | owner | assignee | size | why | source | DoD | status |
|----|-------|-----|---------|-------|----------|------|-----|--------|-----|--------|
| SEALED-3 | Ежегодная ручная ротация ключа Sealed Secrets | - | Maintainer (internal) | dev |  | S | автообновление ключа выключено, ротация вручную раз в год (ADR-028 п. 6); ключ создан 2026-11-13, ротация 2026-12-04 (новый ключ `keylkgms`) | decision: ADR-028 п. 6 | не позднее 2027-12-04 ротация проведена по `docs/runbooks/malinina-kubernetes.md` («Sealed Secrets»): `pub-cert.pem` обновлён, секреты перешифрованы, копия в менеджере паролей заменена, дата в таблице раздела, срок в этой строке перенесён на год | todo |
| OBS-2 | Loki и Alloy через ArgoCD, данные Loki на томе, источник Loki в Grafana | - | Maintainer (internal) | dev |  | M | логи живут только в stdout пода, поиска нет (ADR-016); решения - ADR-016 п. 1-10 | asked: owner 2026-11-11, ADR-016; том вместо Spaces и чтение через API - owner 2026-12-05 | Applications `loki` и `alloy` в `deploy/argocd/` синхронизированы, версии чартов точные после кулдауна (ADR-016 п. 8, ADR-006); источник `Loki` в `deploy/monitoring/grafana-values.yaml`, логи `bf` ищутся в Grafana; retention 30 дней через compactor; namespace, метки, п. 9 - ADR-016; PV тома Loki закреплён (`deploy/volumes/loki-pv.yaml`, 2026-12-05); requests - по замеру за 7 дней (не раньше 2026-12-12) в таблице «Замеры» `docs/runbooks/malinina-kubernetes.md` | todo |

## Epic: Продукт

| id | title | cap | persona | owner | assignee | size | why | source | DoD | status |
|----|-------|-----|---------|-------|----------|------|-----|--------|-----|--------|
| CP-1 | Бизнес-рамка checkpoints: что это, для кого, связь с пирожными | - | `Владелец-оператор` | product |  | S | второй продукт на `cp.malinina.ca` есть в инфраструктуре (ADR-008 п. 6, ADR-027 п. 2), но не в `PRODUCT.md`, `personas.md` и BDR; владелец 2026-12-04 отложил: «всю бизнесовую часть позже детально обсудим»; вход checkpoints решён - Auth0 (ADR-031 п. 25-34, 2026-12-06); общие ли пользователи и права - открыто | owner 2026-12-04 | владелец описал checkpoints; `docs/PRODUCT.md` и при нужде `docs/personas.md` обновлены, BDR записан; решено, общие ли пользователи и данные с пирожными (запись ADR-031 или BDR) | todo |
| CPAUTH-1 | `cpbe` проверяет пользователя, вошедшего в `cpfe` через Auth0 | - | `Владелец-оператор` | dev |  | M | `cpfe` входит через Auth0 локально и в кластере (`cpfe-local`, `cpfe-prod`), но `cpbe` личность не проверяет (ADR-031 п. 31) | decision: ADR-031 | способ, которым `cpbe` проверяет пользователя (access token, API в Auth0), выбран владельцем и записан в ADR-031; tRPC `cpbe` отказывает запросу без пользователя | todo |
| METRICS-1 | North Star и метрики успеха - после первых фич | - | `Владелец-оператор` | product |  | S | успех - движение по цепочке «курс -> ингредиенты -> заготовка -> готовое -> продано» (`docs/PRODUCT.md`, «Success metrics»); числа владелец отложил: «мы только начинаем» | decision: PRODUCT-1, владелец 2026-11-12 | владелец выбрал числа по опыту первых фич; «Success metrics» в `docs/PRODUCT.md` их называет, порог ставки записан; кандидаты - `docs/discovery/product-vision/2026-11-12-owner-north-star.md` | blocked:SPEC-1 |
| SPEC-1 | Первая спека возможности | - | `Владелец-оператор` | product |  | M | без спеки нет работы по циклу стандарта | asked: owner 2026-11-05 | спека проходит clarify-гейт и записана в `capability-map.json`; спека заказов несёт поля, согласие на рекламу, страницу Privacy и удаление по BDR-002 | todo |
| CONTRACT-4 | Первый модуль с `toZod` в DTO: рёбра графа turbo и проверка образа frontend на настоящем DTO | - | Maintainer (internal) | dev |  | S | рёбра `@bf/query-filter` приходят с первым `*.request.dto.ts` на `toZod` (ADR-014 п. 23, ADR-012 п. 16); настоящего DTO нет, сборка образа frontend с `toZod(S)` в CI не проверяется; блокировку перенести на строку модуля, когда она появится | decision: ADR-012, ADR-014 п. 23 | `@bf/query-filter` как `workspace:*` в `dependencies` backend-приложения и `packages/contracts`, lockfile обновлён; `docker build -f apps/frontend/Dockerfile .` с настоящим DTO проходит, контейнер отвечает `200` (запись в CHANGELOG); `pnpm contracts:typecheck` проходит; хеш `@bf/contracts#typecheck` меняется после правки DTO (`turbo run typecheck --filter=@bf/contracts --dry=json` до и после), иначе исправлены `inputs` в `turbo.json`; DTO компилируется с `verbatimModuleSyntax: true`; Confirmation ADR-012 и ADR-014 ссылаются на эту проверку; `pnpm deps` зелёный | blocked:SPEC-1 |
| SPEC-2 | Спека «курсы»: загрузка и хранение медиа - вопросы, которые она обязана закрыть | - | `Владелец-оператор` | product |  | M | ADR-033 п. 5, 14 отдали спеке курсов: проверку загрузок (тип, размер, содержимое, сканирование), TTL ссылок, лимиты и multipart, показ через presigned GET, срок хранения оригиналов и уборку сирот (BDR-002), передачу медиа в OpenAI (ADR-032) | decision: ADR-033, ADR-030 | спека курсов (`spec-specify`, через SPEC-1) отвечает на каждый вопрос в `## Clarifications` или называет строку, которая его решает; ось Input validation ADR-030 для загрузок закрыта | blocked:SPEC-1 |
| STORAGE-1 | S3-клиент и локальный эмулятор Spaces, правило границ для клиента | - | Maintainer (internal) | architect |  | S | клиент и эмулятор не выбраны (ADR-033 п. 11); `dep-3-domain-no-libraries` не ловит импорт клиента из `application/` (как с `openai`: `dep-4-openai-only-in-infrastructure`) | decision: ADR-033 | решение в ADR-033: клиент (точная версия после кулдауна ADR-006) и эмулятор в `compose.yaml` или «не нужен» с причиной; правило в `.dependency-cruiser.mjs` держит клиент в `infrastructure/`, фикстура в `scripts/boundaries.test.ts`; сделано до добавления клиента; бакет медиа и его Limited-ключ созданы владельцем и проверены (`docs/runbooks/spaces.md`) | blocked:SPEC-1 |
| AUTH-2 | Второй фактор (TOTP) для входа в админку | - | `Владелец-оператор` | dev |  | M | без второго фактора админка (цены, заказы) держится на пароле, лимитах и счётчике (ADR-031 п. 9, Consequences); владелец отложил его после первой спеки | decision: ADR-031 | механизм записан в ADR-031 (новая зависимость или `node:crypto`, ADR-006), обязательность для аккаунта владельца и восстановление записаны; вход без второго фактора отклоняется там, где он включён; тесты спеки зелёные | blocked:SPEC-1 |
| AUTH-3 | Вход и сессии: аккаунты, argon2id, сессии в Postgres, команда оператора, счётчик попыток | - | `Владелец-оператор` | dev |  | L | ADR-031 п. 1-9, 18-24; ждёт ещё DBSEC-4 (пометка критичных команд); сначала спека доступа (`spec-specify`, `ddd-plan-module`); режется на: сессии и вход / команда оператора / счётчик попыток | decision: ADR-031 | спека доступа `ready-to-develop` и решает то, что ей отдал ADR-031 п. 24; исход входа - ADR-031 п. 19-21, токен - п. 5; таблицы и слайсы по AIP-3; пароль не попадает в argv и логи (ADR-031 п. 8, тест); команду оператора выполняет владелец (ADR-031 п. 7); тесты TST-1..2 и `pnpm deps` зелёные | blocked:SPEC-1 |
| AUTH-4 | Права как данные: разрешения аккаунта, проверка в обработчике через порт, scope в `WHERE` | - | `Владелец-оператор` | dev |  | M | ADR-031 п. 10-14; Даня раздаёт права Валерии позже, у неё на старте их нет | decision: ADR-031 | таблица разрешений и порт доступа с in-memory дублем; аккаунт владельца проходит любую проверку; первая спека возможности называет свои разрешения и scope; отказ - типизированный код, адаптер мапит его в транспорт; поведенческие тесты: нет сессии, нет разрешения, чужой scope | blocked:AUTH-3 |
| TEST-4 | Тесты фронтенда: компонентный или браузерный уровень и инструмент | - | Maintainer (internal) | architect |  | S | уровня нет, инструмент не выбирался (ADR-015 п. 12); новая зависимость требует записи (R21) | decision: ADR-015 | решение в ADR-015: уровень и инструмент (или «не нужен» одной строкой); к первой спеке с критерием приёмки в интерфейсе | blocked:SPEC-1 |

## Statuses

`todo` / `doing` / `blocked:<id>` / `done`. Закрытая строка уходит в [`backlog-archive.md`](backlog-archive.md) с указателем на то, во что превратилось её содержимое.
