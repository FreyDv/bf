# bf

Платформа для одного владельца: знания о готовке, заказы, платежи и аналитика в одном месте, плюс доступ ChatGPT к данным через MCP. Продуктов два: пирожные на `malinina.ca` и checkpoints на `cp.malinina.ca`. Что и зачем: [`docs/PRODUCT.md`](docs/PRODUCT.md).

## Состояние

- Стек выбран ([ADR-007..033](docs/decision-records/adr/README.md)); по паре приложений на продукт выкатываются в кластер (`malinina.ca`, `cp.malinina.ca`), у каждого продукта своя база Postgres, NATS и CDC через Debezium.
- Продуктового кода нет: ни одной спеки возможности. Что дальше - [`docs/backlog.md`](docs/backlog.md).

## Что внутри

| Путь | Что это |
|------|---------|
| `apps/malfbe`, `apps/cpbe` | backend пирожных и checkpoints: модульные монолиты на NestJS, API через tRPC |
| `apps/malfe`, `apps/cpfe` | frontend пирожных и checkpoints: Next.js |
| `packages/` | общий код: `config`, `contracts`, `kernel`, `query-filter`, `db-utils`, `test-db` |
| `deploy/` | Helm-чарты и приложения ArgoCD |
| `specs/` | спеки возможностей: поведение системы |
| `docs/` | продукт, архитектура, решения, бэклог, runbooks, база знаний - [`docs/README.md`](docs/README.md) |

Устройство: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md). Почему так: [`docs/decision-records/`](docs/decision-records/).

## Начать работу

```bash
nvm use          # версия Node из .nvmrc
pnpm install
pnpm build && pnpm lint && pnpm typecheck && pnpm test
pnpm deps        # границы архитектуры
```

Все команды и соглашения - в [`AGENTS.md`](AGENTS.md); его читают первым и люди, и агенты.

## Правила

Оба стандарта обязательны:

- [repositorystandards.com](https://repositorystandards.com): спеки по возможностям, записи решений, бэклог. Проверка: `node scripts/self-verify.mjs`.
- Domain-Driven Hexagon: правила backend, грузятся в каждую сессию агента - [`.claude/rules/architecture-rules.md`](.claude/rules/architecture-rules.md).

База знаний по ним: [`docs/standards/`](docs/standards/README.md).
