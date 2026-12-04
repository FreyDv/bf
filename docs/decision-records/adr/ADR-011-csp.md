# ADR-011: Content-Security-Policy frontend

| | |
| --- | --- |
| **Status** | Accepted |
| **Date** | 2026-11-15 |
| **Author** | агент |
| **Decided by** | агент по поручению владельца; механизм (nonce) и область задал владелец |
| **Tags** | security, frontend, csp |

## Context
- Витрина и админка на одном origin (ADR-027, ADR-031): CSP - смягчение XSS наравне с `HttpOnly`.
- Nonce создаётся на каждый запрос; `headers()` в `next.config.ts` статична и nonce нести не может.
- Next 16.4.x берёт nonce из заголовка запроса `Content-Security-Policy`, который ставит `proxy.ts`, и ставит его на свои скрипты; нужен динамический рендеринг; PPR с nonce несовместим.
- `experimental.sri` в `next` 16.4.4 (проверено 2026-11-15): инлайновые bootstrap-скрипты Next выходят без `integrity`, `'unsafe-inline'` не снять.
- HSTS, `nosniff`, `Referrer-Policy`, `X-Frame-Options` даёт ingress на все маршруты (ADR-027).

## Options considered
| Развилка | Выбрано | Отклонено и почему |
| --- | --- | --- |
| Защита скриптов | nonce и `'strict-dynamic'` через `proxy.ts`, рендеринг на запрос | статика с `'unsafe-inline'`: внедрённый инлайн-скрипт проходит; SRI: инлайн Next без хеша |
| `style-src` | `'self' 'unsafe-inline'` | nonce для стилей: инлайн-стили Next и UI-библиотек ломаются |
| Режим | enforce, без точки приёма отчётов | report-only без приёмника: ничего не защищает; с приёмником: backend-код и хранение отчётов |
| Вне production | та же политика плюс послабления dev | без CSP: нарушения видны только после сборки |

## Decision
1. Политику строит `proxy.ts` frontend-приложения (`apps/malfe/proxy.ts`, `apps/cpfe/proxy.ts`; с выносом каркаса - из общего пакета, ADR-008 п. 8) на каждый запрос: nonce - `Buffer.from(crypto.randomUUID()).toString('base64')`; заголовок `Content-Security-Policy` ставится и на запрос (из него Next берёт nonce), и на ответ.
2. Директивы: `default-src 'self'; script-src 'self' 'nonce-<nonce>' 'strict-dynamic'; style-src 'self' 'unsafe-inline'; img-src 'self'; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`. Причина каждой - комментарий рядом в `proxy.ts`.
3. Каждая страница рендерится на запрос: корневой `app/layout.tsx` ждёт `connection()`, страница не может остаться статической по забывчивости.
4. Matcher пропускает `_next/static`, `_next/image`, `favicon.ico` и prefetch-запросы (`next-router-prefetch`, `purpose: prefetch`); неизвестный путь (404) заголовок получает.
5. `next.config.ts` заголовков не отдаёт; остальные заголовки безопасности - ingress (ADR-027).
6. `style-src 'unsafe-inline'` принят: внедрённый стиль CSP не останавливает, до триггера в «Revisit when».
7. `NODE_ENV`: в development `script-src` плюс `'unsafe-eval'` (React refresh); в production плюс `upgrade-insecure-requests`.
8. Режим enforce; `report-uri` и `report-to` нет.
9. `blob:`, `data:` и адрес Spaces (`connect-src`, `media-src`) добавляет та функция, которой они нужны, в своей правке (ADR-033); без новой записи, если сужения нет.
10. PPR и Cache Components не используются, пока политика на nonce.
11. Автотеста политики нет, пока не выбран frontend-инструмент тестов (ADR-015, TEST-4).

## Consequences
- Плюс: внедрённый инлайн-скрипт без nonce не выполняется; зависимостей не добавлено.
- Минус: каждый запрос рендерится на поде (`Cache-Control: private, no-cache, no-store, max-age=0, must-revalidate`), без CDN-кэша, ISR и статической генерации; для «Hello world» на 1 реплике `cpu 50m` это пренебрежимо.
- Минус: `'strict-dynamic'` доверяет скриптам, загруженным доверенным скриптом; браузеры без него опираются на `'self'`.
- Минус: без автотеста ослабление политики ловит только ревью.

## Confirmation
- Ревью и ручная проверка: `pnpm build` (маршруты `ƒ`); `curl -sI` на `/` и на 404 - `Content-Security-Policy` без `'unsafe-inline'` в `script-src`; все `<script>` в HTML с nonce из заголовка; два запроса - разные nonce; браузер без нарушений CSP в консоли.

## Revisit when
- Рендеринг на запрос стал заметной долей нагрузки пода или нужен CDN-кэш (первая настоящая страница витрины с SSR - триггер ADR-023).
- Подъём `next`: инлайн-скрипты получают `integrity` при `experimental.sri` - SRI снова вариант без динамического рендеринга.
- Первая UI-библиотека или пользовательское содержимое на страницах: `style-src` на nonce (п. 6).
- Нужны PPR или Cache Components.
- Выбран frontend-инструмент тестов: тест политики (п. 11).
- Найден XSS, который `HttpOnly` и CSP не гасят (триггер ADR-031).

## Related
- ADR-010, ADR-015, ADR-023, ADR-027, ADR-031, ADR-033; backlog AUTH-2, TEST-4, SPEC-2.
