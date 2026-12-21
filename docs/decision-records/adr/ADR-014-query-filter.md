# ADR-014: Фильтры, поиск, сортировка и пагинация query

| | |
| --- | --- |
| **Status** | Accepted |
| **Date** | 2026-11-16; раскладка enum клиента и роутер модуля - 2026-12-20 |
| **Author** | владелец (контракт), агент (пакет, entry `drizzle`, поиск и страницы, слои) |
| **Decided by** | контракт фильтра - владелец (2026-11-08); остальное - агент по поручению владельца (ADR-005) |
| **Tags** | api, contract, query, architecture, database |

## Context
- Каждый модуль отдаёт списочные query через tRPC (ADR-012); фильтр, поиск и страницы должны выглядеть одинаково во всех модулях.
- Из одного описания нужны тип TS, схема Zod и SQL; Zod запрещён в домене (VAL-2), Drizzle - вне infrastructure (DEP-2).
- APP-10 разрешает handler'у читать хранилище напрямую, DEP-2 и DEP-4 требуют порт.
- Фильтр по связи часто пересекает границу модуля, а DEP-5 запрещает чужие таблицы.
- Нормативный текст контракта и правила QRY-1..26 - `.claude/rules/query-filter-rules.md`; здесь только решения за ними.

## Options considered
| Развилка | Выбрано | Отклонено и почему |
| --- | --- | --- |
| Описание поля | билдеры `str(...)`, `int(...)`: чистые данные | Zod-схема в поле: Zod в application, исключение из DEP-2 |
| Вложенный фильтр в SQL | только `EXISTS` / `NOT EXISTS` | `JOIN` (+`DISTINCT`): размножает строки, ломает `LIMIT`/`COUNT`, нарушает DEP-5 |
| Чужой модуль | `public/` владельца, связи в одну сторону | общие таблицы для чтения: отход от DEP-5 |
| Query handler и БД | read-порт | Drizzle в handler: исключение из DEP-2 |
| Enum API | файл `dtos/*.enum.ts` backend, реэкспорт через `@bf/contracts`; у домена свой | один enum: домен зависит от контракта API (DEP-3); в `packages/contracts`: пакет без сборки, Node не исполняет TS enum из исходника |
| Форма тулкита | один пакет, три entry, `dist/` | исходники `.ts` (образ не исполнит их из `node_modules`); три пакета (против QRY-6) |
| `zod`, `drizzle-orm` в пакете | peer + dev, один экземпляр | обычная зависимость: два экземпляра в дереве |
| Тип `toZod(S)` | объявлен явно | выведенный: тяжёлый тип в `RouterInputs`, равенство с `FilterOf<S>` не гарантировано |
| Где лимиты | `toZod` и `compile` | только одно место: ручная сборка или infrastructure обходят |
| Пустой `in` / `nin` | `NULL` для строки с NULL | `false` / `true`: `nin []` вернул бы NULL, `NOT in []` разошёлся бы с `nin []` |
| Связь на себя | `alias()` в `related` | не поддерживать: дерево - обычная структура |
| Место компилятора для чужих | код в `infrastructure/`, `public/` - реэкспорт | код в `public/`: ослабляет QRY-7 |
| Поиск | `contains` в фильтре, набор `Op.Text` | ключ `search`, полнотекст: нет требования; шаблон `ilike` от клиента |
| Пагинация | `offset`/`limit` с потолками | keyset: нет бесконечной прокрутки и больших таблиц |
| Импорты DTO | белый список целей | чёрный список: новый файл проходит молча |

## Decision

### Контракт
1. Фильтр описывается одним `defineFilter` из билдеров; описание - чистые данные, из него выводятся `FilterOf<S>`, `toZod(S)`, `compile` (QRY-1).
2. Операторы в коде - только `Op.*` (`in` - зарезервированное слово JS); новый оператор или правка общего набора - новой записью (QRY-2, QRY-4).
3. `oneOf` - строковый TS enum или непустой массив; enum клиента - файл `<module>/dtos/<name>.enum.ts` backend, `@bf/contracts/<backend>` его реэкспортирует для frontend; домен держит свой, тест сверяет значения (QRY-20; владелец, 2026-12-20, QUERY-3). Не в `packages/contracts`: у пакета нет сборки, а Node не исполняет TS enum из исходника, backend бы не запустился.
4. Узел - поля и связи через AND плюс `AND`, `OR`, `NOT`; связь один-ко-многим требует ровно один квантор `some`, `none`, `every`.
5. Вложенный фильтр компилируется только в `EXISTS` / `NOT EXISTS` (QRY-11).
6. Чужой модуль доступен только через его `public/`: спека фильтра и компилятор условия (QRY-12).
7. Handler любого query вызывает read-порт, Drizzle только в infrastructure; этим закрыто расхождение APP-10 и DEP-4 (QRY-8).
8. Роутер - один класс `@Router` на модуль в `<module>.router.ts`, в корне модуля, под alias модуля: `nestjs-trpc` держит один роутер на alias, второй класс с тем же alias молча заменяет первый (проверено 2026-12-20). Метод роутера только объявляет процедуру и передаёт её в `<use-case>.procedure.ts` своего среза; срез строит команду или запрос и отправляет; роутер переводит ошибку в код tRPC (QRY-9; владелец, 2026-12-20).
9. Каждая процедура tRPC объявляет `output` из `*.response.dto.ts`: без неё генератор импортирует класс роутера в `server.ts`, frontend падает на декораторах (`TS1241`).
10. Папка `public/` и суффиксы `.router`, `.procedure`, `.filter-spec`, `.filter-binding`, `.filter-compiler`, `.enum` определены в `query-filter-rules.md`; `architecture-rules.md` (STR-6, STR-7) не правится.

### Поиск, сортировка, пагинация
11. `contains` - подстрока без учёта регистра, набор `Op.Text` включается на поле явно; `Op.String` не меняется (QRY-21).
12. Вход `{ filter?, sort?, page? }`, ответ `{ items, total? }`, пагинация `offset`/`limit` (QRY-22..26).
13. Типы сортировки - `core`, схемы `sort`/`page` - `zod`; `ORDER BY`/`LIMIT`/`OFFSET` строит read-адаптер модуля; хелпер в `drizzle` - когда он нужен двум модулям.
14. `contains`, `sort`, `page` построены с первым list-модулем (`spot`): `contains` и `Op.Text` - `packages/query-filter/src/core/operators.ts`, только на `str` (`fields.ts`); типы `SortOf`, `Page` и потолки - `src/core/sort.ts`, `src/core/page.ts`; схемы `sortSchema`, `pageSchema` - `src/zod/sort.ts`, `src/zod/page.ts`; `ILIKE $1 ESCAPE '\'` с экранированием `\`, `%`, `_` - `src/drizzle/compile.ts`; `compileSort` (`NULLS LAST`, первичный ключ `asc` последним) - `src/drizzle/sort.ts`, сразу, не со вторым модулем (п. 13); `LIMIT`/`OFFSET` - read-адаптер модуля. На Postgres - `test/search.e2e.test.ts`.
15. Отложено: индекс `pg_trgm` (миграция первого модуля, где объём оправдывает); `ё` = `е`, морфология, полнотекст, ранжирование - до требования в спеке; сортировка по связи - отдельной записью.

### Пакет `@bf/query-filter`
16. Один пакет `packages/query-filter`, не shared kernel (QRY-6): ESM, `exports` `./core`, `./zod`, `./drizzle` на `dist/` (`types` и `default`), сборка `tsc -p tsconfig.build.json`; тесты и `fixtures.ts` не собираются.
17. Пины: `zod 4.6.7` и `drizzle-orm 0.45.4` - peer + dev; `pg 8.23.1` и `@types/pg 8.23.1` - только dev, для тестов; боевой драйвер backend - `pg` (ADR-019).
18. Проводные формы: `str` как есть; `int` - безопасное целое JS (`bigint` не поддержан); `decimal` - строка `-?\d+(\.\d+)?`, порядок в `between` числовой.
19. `date` - `YYYY-MM-DD`; `datetime` - ISO 8601 с `Z` или смещением, без смещения отклоняется; пустые `in`/`nin` допустимы.
20. Ошибки запроса - issues Zod, все вместе, с путём к узлу (QRY-5, ADP-8); неизвестный ключ - одна ошибка.
21. Лимиты QRY-16 считает `checkLimits` из `core`: `toZod` - первым, на сыром значении, до разбора; `compile` - повторно. Ослабление лимита - `RangeError` (`resolveLimits`).
22. `toZod(S)` объявлен как `z.ZodType<FilterOf<S>, FilterOf<S>>`: input равен output, иначе `RouterInputs` получит `unknown`.
23. Рёбра графа: `@bf/query-filter` в `dependencies` у `@bf/contracts` и backend-приложения приходят с первым `*.request.dto.ts` с `toZod`, иначе образ frontend падает `TS2307` (CONTRACT-4).
24. Тулкит - не бизнес-модуль: спеки capability и gate `ddd-plan-module` нет (STR-1, PRG-1 не применяются).

### Entry `drizzle`
25. `defineBinding(spec, fields)` требует колонку на каждое поле и не допускает лишних (QRY-15); проверка повторяется на рантайме.
26. `related(table, on, binding)`: `on` - SQL корреляции, спека связи сверяется со спекой поля; `table` может быть из `alias()` - по алиасу на уровень пути.
27. `from` алиаса - `"<схема>"."<оригинал>" "<алиас>"` через `sql.identifier` из таблицы привязки; обычная таблица - как есть; `sql.raw` не используется.
28. `compile(binding, filter, { limits? })` возвращает один скобочный `SQL` только условия `WHERE`; scope снаружи: `and(scope, фрагмент)` (QRY-17).
29. `some` - `exists`, `none` - `not exists`, один-к-одному - `exists`, `every` - `not exists (... and (узел) is not true)` (QRY-13); `NOT` над связью - `not (exists ...)`.
30. Значения - параметры шаблона `sql` без кодировщика колонки: тип приводит Postgres по колонке.
31. `in []` - `case when col is null then null else false end`, `nin []` - то же с `true` (QRY-14).
32. Кривой ввод в `compile` - `TypeError` (ошибка программиста, ERR-3), превышение лимита - `RangeError`.
33. Тесты пакета: `*.e2e.test.ts` - в `test:e2e` (`vitest.e2e.config.ts`, `@bf/test-db`, схема на файл, ADR-015); тесты нескольких entry - в `test/`.

### Границы в `.dependency-cruiser.mjs`
34. Правила тулкита читают и имя пакета, и путь в `dist/`: `qry-7-domain-no-toolkit`, `qry-7-zod-entry-only-in-adapters`, `qry-7-drizzle-entry-only-in-infrastructure`.
35. Состав пакета: `qry-6-core-no-libraries`, `qry-6-zod-entry-only-zod`, `qry-6-drizzle-entry-only-drizzle-orm` (и их варианты для тестов), `qry-6-entries-are-independent`, `qry-6-toolkit-no-apps`.
36. Компилятор фильтра: код в `infrastructure/<x>.filter-compiler.ts`, `public/` его реэкспортирует (`qry-public-compiler-reexports-own-infrastructure`); чужой импортирует его только из infrastructure (`qry-12-filter-compiler-only-from-infrastructure`).
37. `.filter-spec` нейтрален для application, адаптеров и infrastructure; домен его не читает (`dep-2-domain-no-filter-spec`); спек - лист (`qry-filter-spec-is-leaf`).
38. `.filter-binding` - только в infrastructure (`qry-filter-binding-only-in-infrastructure`).
39. `public/` домен не импортирует (`dep-2-domain-no-public`); `public/` импортирует только `public/`, entry `core`, `.filter-spec` и `.enum` (`qry-public-only-contract-files`).
40. DTO и `.enum` backend импортируют только файлы контракта вне `domain/`, entry `core` и `zod`, `zod`, enum `packages/contracts`; не индекс `@bf/contracts` (цикл) (`contracts-dto-imports-only-contract-files`).
41. Регэкспы суффиксов контракта живут в `scripts/lib/backend-contract-files.ts` (R4); новый суффикс - правка этого файла и этой записи.

## Consequences
- Плюс: один способ писать фильтр, поиск и страницы; поле без разрешения недоступно; вложенный фильтр не размножает строки корня.
- Плюс: точный тип фильтра доходит до frontend; лимиты и ошибки одинаковы во всех модулях.
- Минус: enum API и enum домена существуют отдельно.
- Минус: внешний ключ каждой связи в фильтре обязан иметь индекс (QRY-11).
- Минус: расхождение схемы `toZod` и типа ловят тесты пакета, не компилятор.
- Минус: `int` - только безопасные целые JS, `decimal` - строка без экспоненты.
- Минус: `compile` читает `Table.Symbol` через приведение типа; один алиас на узле и потомке затеняет внешний - не ловится.
- Минус: что `public/*.filter-compiler.ts` только реэкспортирует, cruiser не различает - за `ddd-review`.
- Минус: `offset` дорожает на больших смещениях; `contains` без индекса - последовательный просмотр; `ILIKE` различает `ё` и `е`.

## Confirmation
- `pnpm typecheck`: type-level тесты (`expectTypeOf`, `@ts-expect-error`) в `packages/query-filter/src/**/*.test.ts`.
- `pnpm test`: `src/core/core.test.ts`, `src/zod/to-zod.test.ts`, `src/drizzle/compile.test.ts` (текст SQL, запрет `sql.raw`), `src/drizzle/binding.test.ts`.
- `pnpm test:e2e`: `test/compile.e2e.test.ts`, `test/parity.e2e.test.ts`, `test/tree.e2e.test.ts` на тестовой базе (`DB_NAME` шага `End-to-end tests` в `ci`).
- `pnpm deps` и `pnpm deps:test` (`scripts/boundaries.test.ts`): шаги `Architecture boundaries` и `Boundary rules fire on violations` в `.github/workflows/ci.yml`.
- `ddd-review`: пункт 9 чеклиста AIP-6.

## Revisit when
- Первый list-модуль: реальные рёбра не ложатся в правила, реализация `contains`/`sort`/`page` расходится с записью, образ frontend не собирается с `toZod` (CONTRACT-4).
- Read-модель уходит в отдельную базу или модуль - в отдельный сервис: `EXISTS` через границу станет невозможен.
- `nestjs-trpc` перестаёт раскрывать схему из `toZod(S)`, начинает сливать роутеры одного alias (тогда вернуться к роутеру на срез) или импортирует роутер при заданном `output`.
- `drizzle-orm` 1.0 без prerelease или изменение рендера таблицы и `alias()`.
- Нужны `bigint`, `ё` = `е`, морфология, поиск по нескольким полям сразу, keyset-курсор или связь «потомки на любую глубину».
- DTO нужен `@bf/kernel`: добавить его в список импортов DTO.

## Related
- ADR-002, ADR-006, ADR-008, ADR-012, ADR-013, ADR-015, ADR-018, ADR-019, ADR-031.
- `.claude/rules/query-filter-rules.md` (QRY-1..26); backlog QUERY-3, CONTRACT-4.
