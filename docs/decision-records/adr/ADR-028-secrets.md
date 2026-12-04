# ADR-028: Секреты: Sealed Secrets

| | |
| --- | --- |
| **Status** | Accepted |
| **Date** | 2026-11-14 |
| **Author** | владелец; агент |
| **Decided by** | владелец (инструмент, шифрование всего файла, развилки скрипта); агент по поручению владельца (версия, место контроллера, ротация) |
| **Tags** | security, secrets, deploy, scripts |

## Context
- ArgoCD берёт состояние из Git (ADR-026); секрет открытым текстом в репозитории запрещён (красный флаг 5); доставка воспроизводима из репозитория (R3).
- Репозиторий публичный: шифртекст читает любой.
- `util.parseEnv` мягкий: берёт последний из повторных ключей, режет `a#b` до `a`, принимает `BAD KEY`, пропускает нечитаемую строку; `kubeseal` молча запечатывает пустой stdin.
- Ротация ключа не защищает прошлое: SealedSecret из истории Git расшифровывается старым ключом.
- Строгая область привязывает шифртекст к имени секрета и namespace.
- Сторонним чартам нужен готовый манифест `SealedSecret`, а не значения чарта `app`.

## Options considered
| Развилка | Выбрано | Отклонено и почему |
| --- | --- | --- |
| Инструмент | Sealed Secrets | SOPS + age: плагин ArgoCD; External Secrets с хранилищем: ещё сервис и расход |
| Ротация ключа | вручную раз в год и при подозрении на утечку | умолчание 30 дней: единственная копия ключа молча устаревает, прошлое не защищено |
| Место контроллера | `kube-system`, имя `sealed-secrets-controller` | свой namespace: `--controller-namespace` в каждом вызове |
| Что шифровать | весь `.env.production` | только названные ключи: отклонил владелец |
| Разбор `.env` | своя построчная проверка до `parseEnv` | только `parseEnv`: тихая порча; `dotenv`: зависимость |
| Несколько секретов приложения | файл на секрет | префикс ключа в одном файле: имя секрета не видно по файлу |
| Открытый текст в `secrets.yaml` | `--check` в `pnpm charts` | только gitleaks: значение без образца не отличает |

## Decision
### В кластере
1. Значения приложения - `deploy/apps/<app>/secrets.yaml`; чарт `app` рисует из них SealedSecret (ADR-026).
2. Один секрет на приложение со многими ключами (`<app>-secrets`); отдельный секрет (`extraSecrets`) - только если часть значений нужна не всем процессам.
3. Область строгая (имя и namespace); cluster-wide и namespace-wide не используются.
### Контроллер и ключи
4. Chart `sealed-secrets` 2.22.0 (v0.41.2) из `https://bitnami.github.io/sealed-secrets`, Application `deploy/argocd/sealed-secrets.yaml`: значения inline, `kube-system`, `fullnameOverride: sealed-secrets-controller`, синк по ADR-026 п. 11; новая версия - по ADR-006 вместе с версией `kubeseal` в runbook.
5. Пару ключей создаёт контроллер; автообновление ключа выключено: `keyrenewperiod: "0"`.
6. Ротация вручную раз в год и при подозрении на утечку: новый ключ, новый `pub-cert.pem`, перешифровка (`kubeseal --re-encrypt` через контроллер - открытые значения не нужны; или из первоисточников), новая копия всех ключей с меткой `sealedsecrets.bitnami.com/sealed-secrets-key`; порядок - `docs/runbooks/malinina-kubernetes.md`; первая - SEALED-3.
7. Открытый сертификат `deploy/sealed-secrets/pub-cert.pem` меняется только при ротации; шифруем только с ним (`--cert`), не по сети.
8. Закрытый ключ - копией только в менеджере паролей владельца; не в репозитории и не в чате.
9. Утечка закрытого ключа - меняются сами значения, а не только ключ: старые файлы остаются в истории Git.
### Источник значений
10. Значения - `apps/<app>/.env.production` и `apps/<app>/.env.<name>.production`; файл обязан быть проигнорирован git (`git check-ignore`), отслеживаемый или вне репозитория - отказ; локальный `.env` в прод не шифруется.
11. Резервная копия значений - менеджер паролей владельца; `.env.example` не заводим.
12. В GitHub Secrets нет секретов приложения и учётных данных БД; там только ключ бота (ADR-027).
### Скрипт `scripts/seal-secret.ts`
13. `secrets:seal` приложения - `node ../../scripts/seal-secret.ts` без аргументов; корневой `pnpm secrets:seal` = `turbo run secrets:seal` без кеша; приложение без `.env.production` - ошибка.
14. `kubeseal --raw --cert deploy/sealed-secrets/pub-cert.pem --scope strict --name <секрет> --namespace <ns>`; значение через stdin, `spawnSync` без shell; значение не попадает в argv, вывод, лог, текст ошибки, временный файл.
15. Проверяется: `kubeseal` в `PATH`, сертификат разбирается `X509Certificate` и не просрочен; версию `kubeseal` и отпечаток не проверяем.
16. Отказ (код 1, без значений) на: повторный ключ, пустое значение, ключ не по `^[A-Z_][A-Z0-9_]*$`, `#` без кавычек в значении, многострочное значение, строку без `=`, файл без ключей; затем `util.parseEnv`, и каждое значение равно строке файла.
17. Пишет только когда весь файл чист и каждый ключ запечатан: атомарно (временный файл рядом, `rename`), файл целиком, ключи в порядке `.env`.
18. `.env.production` -> `<app>-secrets` (`secret.encryptedData`); `.env.<name>.production` -> `<app>-<name>-secrets` (`extraSecrets.<name>.encryptedData`, `<name>` по `^[a-z][a-z0-9-]*$`).
19. Имя приложения = `basename` каталога = релиз Helm = Application (ADR-026 п. 13); namespace `bf`; выход `deploy/apps/<app>/secrets.yaml`; имя длиннее 40 знаков или с `-` на конце - отказ (`trunc 40 | trimSuffix "-"` чарта).
20. Сторонний чарт: `--env <файл> --name <секрет> --namespace <ns> --out <путь>` пишет полный манифест `SealedSecret` (`bitnami.com/v1alpha1`, строгая область).
21. `--check` (из `pnpm charts`, значит в CI): каждое значение `secret.encryptedData` и `extraSecrets.*.encryptedData` в `deploy/apps/*/secrets.yaml` - base64 от 300 знаков, начинается с `Ag` или `AQ`; файл читается в той форме, в какой его пишет скрипт.

## Consequences
- Плюс: секреты воспроизводимы из репозитория, PR и CI открытых значений не видят, ничего платного.
- Плюс: тихая порча значения не доходит до кластера; открытый текст в `secrets.yaml` ловит CI.
- Минус: каждое шифрование меняет все строки `secrets.yaml` и перезапускает поды.
- Минус: боевые значения лежат на диске в `.env.production`.
- Минус: ключ бессрочный, утечка открывает всё, что им запечатано; ротация - ручная задача.
- Минус: потеря ключа - перевыпуск всех значений из первоисточников; значение нельзя прочитать обратно.
- Минус: `--check` судит по виду, не расшифровывает; переименование каталога приложения ломает расшифровку без ошибки в CI.
- Минус: строже `parseEnv`: `#` только в кавычках, `export KEY=...` и `KEY: value` не принимаются.

## Confirmation
- `pnpm secrets:seal:test` (`scripts/seal-secret.test.ts`; в CI и `lefthook.yml`; тест с настоящим `kubeseal` пропускается без него).
- `pnpm charts` вызывает `--check` (`scripts/charts-check.ts`); `pnpm charts:test`: «sealed-secrets Application» (версия, имя, namespace, `--key-renew-period "0"`, CRD), «seal-secret output rendered by the chart».
- gitleaks: `.github/workflows/gitleaks.yml`, `.gitleaks.toml`.

## Revisit when
- Секретов или людей с доступом больше, чем удобно держать в Git: External Secrets.
- Копия ключа переезжает в хранилище с автоматическим бэкапом: автообновление снова дёшево.
- Утечка закрытого ключа.
- Sealed Secrets перестаёт поддерживаться или меняет формат шифртекста так, что `--check` отвергает настоящий.
- Нужны многострочные значения (PEM).
- В репозитории появился парсер YAML: `--check` читает им.

## Related
- ADR-006, ADR-018, ADR-026, ADR-027, ADR-030.
- `docs/runbooks/malinina-kubernetes.md`, раздел «Sealed Secrets»; backlog SEALED-3.
