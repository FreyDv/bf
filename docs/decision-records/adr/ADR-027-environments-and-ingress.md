# ADR-027: Окружения, адреса, ingress

| | |
| --- | --- |
| **Status** | Accepted |
| **Date** | 2026-11-12 |
| **Author** | агент |
| **Decided by** | агент по поручению владельца (2026-11-12); правило «люди проверки не обходят» - владелец 2026-11-11; UI ArgoCD наружу с входом Google - владелец 2026-12-04; второй продукт на `cp.malinina.ca` - владелец 2026-12-04 |
| **Tags** | deploy, ingress, security, ci |

## Context
- Один кластер `malinina`, один сервер `bfdb` (ADR-023); разработчик один.
- Два продукта (ADR-008): пирожные и checkpoints; владелец 2026-12-04: checkpoints на `cp.malinina.ca` - «так ничего покупать не понадобится».
- Сертификат `malinina-ca` покрывает `malinina.ca` и `*.malinina.ca`, A-запись `*` ведёт на балансировщик: `cp.malinina.ca` отвечает с ним без правок (проверено 2026-12-04).
- TLS завершается на балансировщике DO, к узлам идёт http внутри VPC `default-tor1` (`10.118.0.0/20`) - принятый риск (ADR-030).
- Балансировщик DO в режиме HTTP сам ставит `X-Forwarded-For`, `-Proto`, `-Port`.
- `ingress-nginx` выведен апстримом из эксплуатации: после марта 2026 нет исправлений уязвимостей.
- Классическая защита ветки не пускает прямой push бота; `GITHUB_TOKEN` не бывает участником обхода ruleset.

## Options considered
| Развилка | Выбрано | Отклонено и почему |
| --- | --- | --- |
| Окружения | одно, `production` | плюс staging: две базы и вдвое значений при одном разработчике; окружение на PR: динамические базы |
| Адреса | хост на продукт: `malinina.ca`, `cp.malinina.ca`; на каждом `/api` - его backend | `api.malinina.ca`: CORS и cookie между доменами, шире CSP; отдельные домены (`cp-malinina.ca`): покупка, второй сертификат или балансировщик |
| Ingress | Traefik по Ingress API | `ingress-nginx`: без патчей; Gateway API на Cilium DOKS: не проверен, в чарте нет `HTTPRoute` |
| Заголовки | базовые на ingress, CSP во frontend | всё в приложениях: `helmet` - зависимость, ответы ingress без заголовков; всё на ingress: CSP не знает inline-скрипты Next.js |
| IP клиента | `X-Forwarded-For` балансировщика, доверие только VPC | PROXY protocol: только у регионального балансировщика, настройка с двух сторон |
| Учётка бота | GitHub App и ruleset | `GITHUB_TOKEN`: не участник обхода; отдельная ветка или репозиторий манифестов: откат уже не `git revert` в `main` |

## Decision
### Окружение и адреса
1. Окружение одно - `production`: namespace `bf`, Application на приложение (ADR-026), слоя окружений в `deploy/` нет; проверка до выката - локальная среда и e2e на тестовых базах `mal_test`, `cp_test` (ADR-029, ADR-024).
2. Хост на продукт: `malinina.ca` - `/` `malfe`, `/api` `malfbe`; `cp.malinina.ca` - `/` `cpfe`, `/api` `cpbe` (префикс обслуживает backend, Traefik его не срезает и разводит по хосту); внутри хоста same-origin, без CORS. Других доменов нет.
3. Внутри продукта витрина и админка делят origin, cookie и лимиты; продукты - разные origin, cookie хоста одного не видны другому.
4. UI ArgoCD - `argocd.malinina.ca` через Traefik с лимитом частоты, вход только Google (OIDC без Dex), `admin` выключен; роль `admin` - одна почта владельца в ключе `policy.owner.csv` в кластере, в репозитории адреса нет (ADR-030); владелец 2026-12-04. Служебный UI для браузера - поддомен своей записью (Grafana `log.malinina.ca`, ADR-017).
### Ingress
5. Контроллер - Traefik по Ingress API: Application `deploy/argocd/traefik.yaml`, chart `traefik` 42.3.1 (v3.7.17), namespace `traefik`, 2 реплики; версия меняется по ADR-006.
6. Чарт `app` по умолчанию `ingress.className: traefik`.
7. Service Traefik - балансировщик DO `REGIONAL`: сертификат по имени `malinina-ca`, протокол `http`, TLS-порт 443, редирект http -> https, hostname `malinina.ca`; один балансировщик и один сертификат на оба хоста (`cp.malinina.ca` - через `*.malinina.ca`).
8. Entrypoint `websecure` принимает http от балансировщика, свой TLS выключен.
9. Сертификат `malinina-ca` (Let's Encrypt, до 2027-02-09) продлевает DO сам каждые 60 дней, пока DNS зоны `malinina.ca` у DO; при продлении меняется id, поэтому Traefik ссылается по имени (п. 7). Проверено 2026-12-04 (CERT-1): тип `lets_encrypt`, NS зоны у регистратора - DO.
### Заголовки
10. Middleware `security-headers` (Traefik `headers`) на entrypoint `web` и `websecure`: HSTS `stsSeconds: 31536000` с `forceSTSHeader: true`, без `includeSubDomains` и `preload`; `nosniff`; `Referrer-Policy: strict-origin-when-cross-origin`; `X-Frame-Options: DENY`.
11. CSP задаёт frontend (ADR-011); в backend нет `helmet`.
### IP клиента и лимиты
12. PROXY protocol не включается; Traefik доверяет `X-Forwarded-*` только из `10.118.0.0/20` (`forwardedHeaders.trustedIPs` на обоих entrypoint).
13. Лимит частоты - Middleware `rateLimit` чарта `app` на Ingress (`ingress.rateLimit`, значения с причиной в `deploy/apps/<app>/values.yaml`); клиент - крайняя правая запись `X-Forwarded-For` (`ipStrategy.depth: 1`).
### Бот для коммита тега
14. Бот - GitHub App `bf-tag-bot`: только Contents read and write, только репозиторий `FreyDv/bf`, без webhook; токен - `actions/create-github-app-token` v3.3.0, закреплён по SHA.
15. Секреты Actions бота: `BOT_CLIENT_ID`, `BOT_APP_PRIVATE_KEY`; копия ключа - в менеджере паролей владельца.
16. `main` защищает ruleset `main`: PR обязателен, проверки `ci`, `image`, `spec-guard`, `secret scan`, force-push и удаление запрещены (ADR-003); единственный участник обхода - этот App; люди обхода не получают; классической защиты нет.

## Consequences
- Плюс: поддерживаемый контроллер; заголовки в одном месте; same-origin без CORS.
- Плюс: второй продукт без покупки домена, нового сертификата и балансировщика.
- Плюс: обход защиты `main` есть только у бота.
- Минус: заголовки entrypoint получают только ответы с маршрутом; ответ без маршрута идёт без них (принято владельцем 2026-11-14).
- Минус: HSTS без `includeSubDomains`: поддомены, и `cp.malinina.ca` тоже, HSTS от `malinina.ca` не получают; свой HSTS у них - от того же Middleware на entrypoint.
- Минус: лимит считается на реплику: клиент получает до двух лимитов.
- Минус: утечка закрытого ключа App даёт запись в `main`.

## Confirmation
- `pnpm charts:test` (`scripts/charts.test.ts`: «traefik Application», «app chart: ingress», «app chart: rate limit»).
- Ruleset и бот: команды раздела Diagnose в `docs/runbooks/github-settings.md`.
- Заголовки и IP клиента на кластере: `docs/runbooks/malinina-kubernetes.md`, разделы «Миграция ingress» и «Лимит частоты и IP клиента».

## Revisit when
- Появляется второе окружение (staging или preview).
- Админке нужны свои cookie, лимиты или заголовки: отдельный origin.
- Продукту нужен свой домен (не поддомен `malinina.ca`): сертификат и, возможно, балансировщик.
- Gateway API на Cilium DOKS проверен и работает.
- Появляется второй разработчик: бот и ruleset вместе с ADR-026; второй пользователь ArgoCD - группы вместо почты.
- Google-вход ArgoCD подвёл или публичный UI атакуют: вернуть `port-forward`.
- Traefik теряет поддержку или уязвимость не исправляется в разумный срок.
- Сертификат не продлился (алерт `probe_ssl_earliest_cert_expiry`, ADR-017) или DNS зоны ушёл от DO: свой сертификат и ручное продление.

## Related
- ADR-003, ADR-006, ADR-011, ADR-017, ADR-023, ADR-024, ADR-026, ADR-029, ADR-030.
- `docs/runbooks/malinina-kubernetes.md`, `docs/runbooks/github-settings.md`.
