# Runbook: Spaces (DO Object Storage)

Serves: владелец-оператор и агент, действующий за него. Целевая настройка хранилища, ключи, проверки владельца.
Решения - ADR-033 (хранилище, ключи). Логи Loki хранит на томе, не здесь (ADR-016 п. 2).

- На 2026-12-04 Spaces пуст: бакетов, ключей и подписки нет (панель DO, владелец). Бакет медиа создаётся со
  STORAGE-1; проверки ниже - после создания. `doctl` бакеты и ключи не показывает, агент к
  хранилищу не ходит.
- Команды `s3cmd` и `aws` ниже не запускались: синтаксис сверить с `s3cmd <команда> --help`; расхождение - сообщить
  агенту, не править runbook по догадке.

## Целевое состояние

| Что | Значение |
|---|---|
| Протокол | S3 API, `https://<регион>.digitaloceanspaces.com` |
| Бакеты | по одному на назначение; медиа курсов и фото точек checkpoints (ADR-033 п. 6, 15), ни один ещё не создан |
| Доступ к объектам | только `private` (ADR-033 п. 2) |
| Ключи приложений | Limited, по одному на бакет и потребителя, в SealedSecret потребителя (ADR-033 п. 7) |
| Ключ владельца | Full access, **только в менеджере паролей**; не в кластер, репозиторий, чат, GitHub Secrets (ADR-033 п. 8) |
| CORS | бакет медиа - как в `cors.xml` ниже |
| Незавершённые multipart | отмена через 7 суток на каждом бакете |
| Удаление объектов | медиа - решит спека курсов (SPEC-2) |

Записывает владелец после проверок:

| Что | Бакет медиа |
|---|---|
| Имя | не записано |
| Регион | не записано |
| ACL | не записано |
| Дата сверки | не записана |

## Ключи

- Создаются, меняются и удаляются **только в панели DO** (Spaces Object Storage -> Access Keys): API и CLI этого не
  умеют, `doctl` ключей не видит.
- Секрет показывается один раз. Перегенерация необратима и сразу отключает всех со старым значением.
- Типы: Limited (выбранные бакеты: Read или Read/Write/Delete) и Full access (все бакеты, настройка). Limited-ключи
  несовместимы с политиками бакета, поэтому политик нет.
- Источник: https://docs.digitalocean.com/products/spaces/how-to/manage-access/ - перечитать перед шагами.

### Создать ключ приложения

1. Панель DO -> Spaces Object Storage -> Access Keys -> Create Access Key -> Limited access.
2. Имя по смыслу: потребитель и бакет (`malbe-media`).
3. Права: **один** бакет, Read/Write/Delete (presigned PUT, показ, удаление).
4. Секрет сразу в менеджер паролей одной записью с идентификатором ключа; не на диск, не в чат.
5. Запечатать (ADR-028): backend - в `apps/<backend>/.env.production` или `apps/<backend>/.env.<name>.production`, затем
   `pnpm secrets:seal`. Имена секретов и ключей задаёт спека курсов. Открытое значение в репозиторий не попадает.
6. Очистить буфер обмена, если секрет шёл через него.

### Ключ владельца (Full access)

Создаётся тем же путём (Full access), живёт только в менеджере паролей. Нужен для проверок, CORS и multipart.
Инструмент - `s3cmd` на машине владельца (не зависимость репозитория):

1. `s3cmd --configure -c ~/.s3cfg-bf-spaces`: ключ и секрет из менеджера паролей, адрес `<регион>.digitaloceanspaces.com`,
   шаблон бакета `%(bucket)s.<регион>.digitaloceanspaces.com`; файл вне репозитория, `chmod 600`.
2. Все команды ниже - с `-c ~/.s3cfg-bf-spaces`.
3. После работы `rm ~/.s3cfg-bf-spaces`: Full-access ключ на диске не живёт.

### Ротация и утечка

- Плановой ротации нет; менять при утечке или подозрении (ADR-033 п. 9).
- Утечка Limited-ключа: новый ключ с теми же правами -> запечатать и выкатить -> убедиться, что потребитель работает
  (backend: загрузка) -> удалить старый. Перегенерация секрета проще, но до выката
  потребитель без доступа.
- Утечка Full-access ключа: удалить в панели, создать новый; Limited-ключи не затрагиваются.
- Утечка приватного ключа Sealed Secrets - сначала новые значения (в том числе ключи Spaces), затем новый ключ
  контроллера ([malinina-kubernetes.md](malinina-kubernetes.md), Sealed Secrets, ротация).

## Настройка бакетов

Выполняет владелец Full-access ключом. Порядок: проверки 1-3, настройка, проверка 6.

### CORS на бакете медиа

Панель DO не умеет `ExposeHeader`, поэтому - файлом `cors.xml` вне репозитория:

```xml
<CORSConfiguration xmlns="http://s3.amazonaws.com/doc/2006-03-01/">
  <CORSRule>
    <AllowedOrigin>https://malinina.ca</AllowedOrigin>
    <AllowedMethod>PUT</AllowedMethod>
    <AllowedMethod>GET</AllowedMethod>
    <AllowedMethod>HEAD</AllowedMethod>
    <AllowedHeader>Content-Type</AllowedHeader>
    <ExposeHeader>ETag</ExposeHeader>
    <MaxAgeSeconds>3600</MaxAgeSeconds>
  </CORSRule>
</CORSConfiguration>
```

1. `s3cmd -c ~/.s3cfg-bf-spaces setcors cors.xml s3://<бакет медиа>`
   (https://docs.digitalocean.com/products/spaces/how-to/configure-cors/).
2. Если включён CDN Spaces - очистить его кэш (ответы из кэша без заголовков CORS). CDN для медиа не включается
   (ADR-033 п. 2).
3. Проверка 6. Предзапрос отвергнут из-за другого заголовка - добавить его в `AllowedHeader` здесь.
4. CORS не заработал - загрузка идёт через backend (ADR-033 п. 4).

`AllowedHeader` `Content-Type` нужен presigned PUT с типом файла; `MaxAgeSeconds` 3600 кеширует предзапрос на час.

### Отмена незавершённых multipart, оба бакета

Неполные части стоят места до отмены. 7 суток - чтобы не оборвать медленную загрузку большого видео. Объекты правило
не удаляет.

1. `s3cmd -c ~/.s3cfg-bf-spaces getlifecycle s3://<бакет>` - правил быть не должно (проверка 4).
2. `s3cmd -c ~/.s3cfg-bf-spaces expire --expiry-mpu-days=7 s3://<бакет>`
   (https://docs.digitalocean.com/products/spaces/how-to/configure-lifecycle-rules/).
3. Снова `getlifecycle`: должно остаться только это правило (заменяет ли команда весь lifecycle - не выяснено).

## Проверки владельца (при создании бакета)

Только чтение, если не сказано иное; везде `-c ~/.s3cfg-bf-spaces`. Результат - в таблицу «Записывает владелец» и в
строку STORAGE-1.

| # | Что | Команда | Ожидаемое |
|---|---|---|---|
| 1 | Бакеты, имена, регион | панель DO -> Spaces Object Storage -> Buckets; `s3cmd ls` | бакет медиа в регионе кластера `tor1` (если Spaces там есть); имя - агенту |
| 2 | ACL | `s3cmd info s3://<бакет>`, строка ACL; снаружи `curl -sI https://<бакет>.<регион>.digitaloceanspaces.com/` | `private`, ответ 403; `public-read` - стоп, сообщить агенту |
| 3 | CORS | `s3cmd info s3://<бакет>`, строка CORS; нет строки - `aws s3api get-bucket-cors --bucket <бакет> --endpoint-url https://<регион>.digitaloceanspaces.com` | до настройки пусто; после - как `cors.xml` |
| 4 | Lifecycle | `s3cmd getlifecycle s3://<бакет>` | до настройки пусто; после - только multipart 7 суток |
| 5 | Ключи | панель DO -> Access Keys | Limited по одному на бакет и потребителя, один Full access; лишние - удалить или записать зачем |
| 6 | CORS из браузерного origin | `curl -si -X OPTIONS -H 'Origin: https://malinina.ca' -H 'Access-Control-Request-Method: PUT' https://<бакет медиа>.<регион>.digitaloceanspaces.com/cors-probe` | `Access-Control-Allow-Origin: https://malinina.ca` и `Access-Control-Allow-Methods` с `PUT` |
| 7 | Подписка и расход | панель DO -> Billing, Spaces | активна ли подписка, сколько занято; квота и цена - https://docs.digitalocean.com/products/spaces/details/pricing/; сверка с бюджетом владельца |

## Не заявлено

- Не используются (BACKUP-1, 2026-12-04): шифрование SSE-C (бакетного шифрования у Spaces нет; ключ клиента ушёл бы в каждый запрос); версионирование (после включения не выключается, данных ещё нет - решает спека курсов SPEC-2); Object Lock (в Spaces не заявлен).
- Срок хранения медиа - спека курсов (SPEC-2).
- Адрес Spaces в `connect-src` и `media-src` CSP - правка `packages/next-csp/src/proxy.ts` (`@bf/next-csp`, общий для `malfe` и `cpfe`) вместе с функцией (ADR-011 п. 9).

## Diagnose

- Содержимое: `s3cmd -c ~/.s3cfg-bf-spaces ls`, `s3cmd -c ~/.s3cfg-bf-spaces du s3://<бакет>`.
- Загрузка из браузера не идёт: проверка 6 (CORS) -> срок presigned-ссылки и права Limited-ключа -> часы стороны,
  выдавшей ссылку.

- Вероятные причины по убыванию: перегенерированный или удалённый ключ; CORS не сходится с origin; неверный регион или
  имя бакета.

## Rollback

- Перед изменением сохранить вывод `info` и `getlifecycle`. Снять CORS: `s3cmd delcors s3://<бакет>`; lifecycle:
  `s3cmd dellifecycle s3://<бакет>`.
- Ключ: старый секрет после перегенерации не вернуть - **сначала новый ключ, потом удаление старого**.
- Потеря бакета или аккаунта DO - вне этого runbook ([recovery.md](recovery.md)); копий данных нет (выше, «Не заявлено»).
