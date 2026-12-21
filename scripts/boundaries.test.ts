// Proves each rule of .dependency-cruiser.mjs fires on a violating import and stays quiet on a
// legal one (ENF-1). Fixtures are built in a temp tree so the real config is used unmodified.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, before, describe, it } from 'node:test';

const root = resolve(import.meta.dirname, '..');
const S = 'apps/malbe/src';
// The second backend: the layer rules read both (ADR-008).
const CP = 'apps/cpbe/src';

// A shell package as a real install has it (ADR-008 item 7): its name, the entry of its exports in dist/ and a
// devDependency, typescript, which the real root node_modules provides.
const shellPackage = (name: string): Record<string, string> => ({
  [`packages/${name}/package.json`]: JSON.stringify({
    name: `@bf/${name}`,
    type: 'module',
    exports: { '.': './dist/index.js' },
    devDependencies: { typescript: '6.0.3' },
  }),
  [`packages/${name}/dist/index.js`]: 'export const ok = 1;',
});

const files: Record<string, string> = {
  // legal imports - none of these may be reported
  [`${S}/orders/domain/money.value-object.ts`]: 'export const money = 1;',
  [`${S}/orders/domain/order.aggregate.ts`]:
    "import { money } from './money.value-object.js';\nexport const order = money;",
  [`${S}/orders/application/ports/order.port.ts`]:
    "import { order } from '../../domain/order.aggregate.js';\nexport const port = order;",
  [`${S}/orders/commands/place/place.command.ts`]: 'export const command = 1;',
  [`${S}/orders/commands/place/place.router.ts`]:
    "import { command } from './place.command.js';\nexport const router = command;",
  // QRY-9: the module's one router at its root delegates to the procedure of a slice
  [`${S}/orders/commands/place/place.procedure.ts`]:
    "import { command } from './place.command.js';\nexport const procedure = command;",
  [`${S}/orders/orders.router.ts`]:
    "import { procedure } from './commands/place/place.procedure.js';\nexport const router = procedure;",
  [`${S}/orders/infrastructure/order.repository.ts`]:
    "import { port } from '../application/ports/order.port.js';\nexport const repo = port;",
  [`${S}/billing/public/invoice.facade.ts`]: 'export const facade = 1;',
  [`${S}/billing/domain/invoice.aggregate.ts`]: 'export const invoice = 1;',
  [`${S}/orders/application/uses-facade.service.ts`]:
    "import { facade } from '../../billing/public/invoice.facade.js';\nexport const x = facade;",
  [`${S}/app.module.ts`]:
    "import { repo } from './orders/infrastructure/order.repository.js';\nexport const app = repo;",

  [`${S}/orders/commands/place/place.request.dto.ts`]: 'export const dto = 1;',
  'packages/contracts/src/generated/malbe/server.ts': `import { dto } from '../../../../../apps/malbe/src/orders/commands/place/place.request.dto.js';\nexport const a = dto;`,

  [`${CP}/customer/hook.guard.ts`]: 'export const guard = 1;',

  // violations
  [`${S}/orders/bad-infrastructure.filter.ts`]:
    "import { repo } from './infrastructure/order.repository.js';\nexport const a = repo;",
  [`${S}/orders/application/bad-guard.service.ts`]:
    "import { guard } from '../bad-infrastructure.filter.js';\nexport const a = guard;",
  'packages/contracts/src/bad-domain.ts': `import { order } from '../../../apps/malbe/src/orders/domain/order.aggregate.js';\nexport const a = order;`,
  [`${S}/orders/domain/bad-application.ts`]:
    "import { port } from '../application/ports/order.port.js';\nexport const a = port;",
  [`${S}/orders/domain/bad-infrastructure.ts`]:
    "import { repo } from '../infrastructure/order.repository.js';\nexport const a = repo;",
  [`${S}/orders/domain/bad-library.ts`]: "import { z } from 'zod';\nexport const a = z;",
  [`${S}/orders/domain/bad-io.ts`]:
    "import { readFileSync } from 'node:fs';\nexport const a = readFileSync;",
  [`${S}/orders/application/bad-infrastructure.service.ts`]:
    "import { repo } from '../infrastructure/order.repository.js';\nexport const a = repo;",
  [`${S}/orders/application/event-handlers/some.domain-event-handler.ts`]: 'export const h = 1;',
  [`${S}/orders/infrastructure/bad-application.adapter.ts`]:
    "import { h } from '../application/event-handlers/some.domain-event-handler.js';\nexport const a = h;",
  [`${S}/orders/commands/place/bad-domain.router.ts`]:
    "import { order } from '../../domain/order.aggregate.js';\nexport const a = order;",
  [`${S}/orders/commands/place/bad-domain.procedure.ts`]:
    "import { order } from '../../domain/order.aggregate.js';\nexport const a = order;",
  [`${S}/orders/bad-infrastructure.router.ts`]:
    "import { repo } from './infrastructure/order.repository.js';\nexport const a = repo;",
  [`${S}/orders/application/bad-cross-module.service.ts`]:
    "import { invoice } from '../../billing/domain/invoice.aggregate.js';\nexport const a = invoice;",
  [`${S}/orders/commands/cancel/cancel.command.ts`]: 'export const cancel = 1;',
  [`${S}/orders/commands/place/bad-slice.command-handler.ts`]:
    "import { cancel } from '../cancel/cancel.command.js';\nexport const a = cancel;",
  [`${S}/orders/domain/cycle-a.ts`]: "import { b } from './cycle-b.js';\nexport const a = b;",
  [`${S}/orders/domain/cycle-b.ts`]: "import { a } from './cycle-a.js';\nexport const b = a;",
  [`${S}/orders/domain/bad-unresolved.ts`]:
    "import { nope } from './missing.js';\nexport const a = nope;",
  'apps/malfe/app/bad-app-import.ts': `import { app } from '../../malbe/src/app.module.js';\nexport const a = app;`,
  // Two products (ADR-008, ADR-012): the layer rules read cpbe too, a generated router reads its own backend only, and a
  // frontend the contracts of its own backend only.
  [`${CP}/routes/infrastructure/route.repository.ts`]: 'export const repo = 1;',
  [`${CP}/routes/domain/bad-infrastructure.ts`]:
    "import { repo } from '../infrastructure/route.repository.js';\nexport const a = repo;",
  [`${CP}/routes/commands/plan/plan.request.dto.ts`]: 'export const dto = 1;',
  'packages/contracts/src/generated/cpbe/server.ts': `import { dto } from '../../../../../apps/cpbe/src/routes/commands/plan/plan.request.dto.js';\nexport const a = dto;`,
  'packages/contracts/src/generated/cpbe/bad-other-backend.ts': `import { dto } from '../../../../../apps/malbe/src/orders/commands/place/place.request.dto.js';\nexport const a = dto;`,
  'packages/contracts/src/malbe.ts': `import { a } from './generated/malbe/server.js';\nexport const malbe = a;`,
  'packages/contracts/src/cpbe.ts': `import { a } from './generated/cpbe/server.js';\nexport const cpbe = a;`,
  'apps/malfe/app/uses-own-contracts.ts': `import { malbe } from '../../../packages/contracts/src/malbe.js';\nexport const a = malbe;`,
  'apps/malfe/app/bad-cp-contracts.ts': `import { cpbe } from '../../../packages/contracts/src/cpbe.js';\nexport const a = cpbe;`,
  'apps/cpfe/app/uses-own-contracts.ts': `import { cpbe } from '../../../packages/contracts/src/cpbe.js';\nexport const a = cpbe;`,
  'apps/cpfe/app/bad-mal-contracts.ts': `import { malbe } from '../../../packages/contracts/src/malbe.js';\nexport const a = malbe;`,

  // Test files (ADR-015 item 15): vitest and the layers of their own module are allowed
  [`${S}/orders/dtos/order.response.dto.ts`]: 'export const response = 1;',
  [`${S}/orders/domain/order.aggregate.test.ts`]: `import { it } from 'vitest';\nimport { order } from './order.aggregate.js';\nimport { port } from '../application/ports/order.port.js';\nexport const t = [it, order, port];`,
  [`${S}/orders/domain/order.e2e.test.ts`]:
    "import { repo } from '../infrastructure/order.repository.js';\nexport const t = repo;",
  [`${S}/orders/application/place.service.test.ts`]:
    "import { repo } from '../infrastructure/order.repository.js';\nexport const t = repo;",
  [`${S}/orders/infrastructure/order.repository.test.ts`]:
    "import { h } from '../application/event-handlers/some.domain-event-handler.js';\nexport const t = h;",
  [`${S}/orders/dtos/order.response.dto.test.ts`]:
    "import { order } from '../domain/order.aggregate.js';\nexport const t = order;",
  [`${S}/orders/commands/place/place.e2e.test.ts`]:
    "import { repo } from '../../infrastructure/order.repository.js';\nexport const t = repo;",

  // The openai SDK (ADR-032): an adapter in infrastructure/ may import it, nothing else may
  [`${S}/orders/infrastructure/legal-openai.adapter.ts`]:
    "import { ok } from 'openai';\nexport const a = ok;",

  // jose (ADR-031), aws4fetch (ADR-033 item 11) and qr (ADR-034 item 3): an adapter in infrastructure/, or its test,
  // may import them, nothing else may
  [`${S}/orders/infrastructure/token-jose.adapter.ts`]:
    "import { ok } from 'jose';\nexport const a = ok;",
  [`${CP}/routes/infrastructure/storage-aws4fetch.adapter.ts`]:
    "import { ok } from 'aws4fetch';\nexport const a = ok;",
  [`${S}/orders/infrastructure/render-qr.adapter.ts`]:
    "import { ok } from 'qr';\nexport const a = ok;",
  [`${S}/orders/infrastructure/render-qr.adapter.test.ts`]:
    "import { ok } from 'qr';\nexport const t = ok;",

  // pino and its Nest and HTTP companions (ADR-016): an adapter in infrastructure/ and the wiring file of a
  // module may import them, nothing else may
  [`${S}/orders/infrastructure/pino-logger.adapter.ts`]:
    "import { pino } from 'pino';\nexport const a = pino;",
  [`${S}/orders/infrastructure/http-logging.config.ts`]:
    "import { pinoHttp } from 'pino-http';\nexport const a = pinoHttp;",
  [`${S}/orders/infrastructure/pino-logger.adapter.test.ts`]:
    "import { pino } from 'pino';\nexport const t = pino;",
  [`${S}/orders/orders.module.ts`]:
    "import { LoggerModule } from 'nestjs-pino';\nexport const a = LoggerModule;",
  [`${S}/orders/application/bad-pino.service.ts`]:
    "import { pino } from 'pino';\nexport const a = pino;",
  [`${S}/orders/application/bad-nestjs-pino.service.ts`]:
    "import { Logger } from 'nestjs-pino';\nexport const a = Logger;",
  [`${S}/orders/commands/place/bad-pino-http.router.ts`]:
    "import { pinoHttp } from 'pino-http';\nexport const a = pinoHttp;",
  [`${S}/orders/public/bad-pino.facade.ts`]: "import { pino } from 'pino';\nexport const a = pino;",
  [`${S}/orders/domain/bad-pino-logger.ts`]: "import { pino } from 'pino';\nexport const a = pino;",
  [`${S}/bad-pino-root.ts`]: "import { pino } from 'pino';\nexport const a = pino;",
  [`${S}/bad-pino-http-main.ts`]:
    "import { pinoHttp } from 'pino-http';\nexport const a = pinoHttp;",
  'packages/kernel/src/bad-pino.ts': "import { pino } from 'pino';\nexport const a = pino;",

  // The shell packages (ADR-008 item 7): a backend or another package imports each by its name, which resolves to the
  // built entry; a shell package imports nothing from an app; @bf/migrate imports no NestJS and no other shell package;
  // the domain imports none of them; their source imports no devDependency; pino stays in the logging package's
  // infrastructure/ and module wiring.
  ...shellPackage('nest-bootstrap'),
  ...shellPackage('logging'),
  ...shellPackage('health'),
  ...shellPackage('migrate'),
  ...shellPackage('database'),
  ...shellPackage('command-bus'),
  'packages/database/src/database.module.ts':
    "import { ok } from '@bf/command-bus';\nimport { ok as logging } from '@bf/logging';\nexport const a = [ok, logging];",
  'packages/database/src/bad-app-import.ts':
    "import { app } from '../../../apps/malbe/src/app.module.js';\nexport const a = app;",
  'packages/command-bus/src/index.ts': 'export const ok = 1;',
  'packages/database/src/bad-command-bus-internals.ts':
    "import { ok } from '../../command-bus/src/index.js';\nexport const a = ok;",
  'packages/migrate/src/bad-database.ts':
    "import { ok } from '@bf/database';\nexport const a = ok;",
  [`${S}/orders/domain/bad-command-bus.ts`]:
    "import { ok } from '@bf/command-bus';\nexport const a = ok;",
  [`${S}/main.ts`]: "import { ok } from '@bf/nest-bootstrap';\nexport const a = ok;",
  'apps/malbe/scripts/migrate.ts': "import { ok } from '@bf/migrate';\nexport const a = ok;",
  'packages/nest-bootstrap/src/shell.module.ts':
    "import { ok } from '@bf/logging';\nimport { ok as health } from '@bf/health';\nexport const a = [ok, health];",
  'packages/logging/src/index.ts': "export { ok } from './logging.module.js';",
  'packages/logging/src/logging.module.ts':
    "import { LoggerModule } from 'nestjs-pino';\nexport const ok = LoggerModule;",
  'packages/logging/src/infrastructure/logging.setup.ts':
    "import { pinoHttp } from 'pino-http';\nexport const a = pinoHttp;",
  'packages/logging/src/infrastructure/uses-typescript.test.ts':
    "import ts from 'typescript';\nexport const t = ts;",
  'packages/migrate/src/migrate.ts':
    "import { readDbConfig } from '@bf/db-utils';\nexport const a = readDbConfig;",
  [`${S}/bad-shell-internals.ts`]:
    "import { ok } from '../../../packages/logging/src/index.js';\nexport const a = ok;",
  'packages/contracts/src/bad-shell-internals.ts':
    "import { ok } from '../../logging/src/logging.module.js';\nexport const a = ok;",
  'packages/nest-bootstrap/src/bad-shell-dist.ts':
    "import { ok } from '../../health/dist/index.js';\nimport { a } from '../../logging/src/infrastructure/logging.setup.js';\nexport const b = [ok, a];",
  'packages/logging/src/bad-app-import.ts':
    "import { app } from '../../../apps/malbe/src/app.module.js';\nexport const a = app;",
  'packages/migrate/src/bad-nestjs.ts':
    "import { Module } from '@nestjs/common';\nexport const a = Module;",
  'packages/migrate/src/bad-nestjs-trpc.ts':
    "import { TRPCModule } from 'nestjs-trpc';\nexport const a = TRPCModule;",
  'packages/migrate/src/bad-logging.ts': "import { ok } from '@bf/logging';\nexport const a = ok;",
  [`${S}/orders/domain/bad-shell.ts`]: "import { ok } from '@bf/health';\nexport const a = ok;",
  'packages/logging/src/bad-dev-dep.ts': "import ts from 'typescript';\nexport const a = ts;",
  'packages/logging/src/bad-pino-entry.ts': "import { pino } from 'pino';\nexport const a = pino;",
  'packages/health/src/bad-pino.ts': "import { pino } from 'pino';\nexport const a = pino;",
  // The frontend shell packages (ADR-008 item 8): a frontend imports each by its name, which resolves to the built
  // entry; they import nothing from an app, no NestJS and no backend shell package, and no devDependency; a backend and
  // a backend shell package import none of them, and a frontend imports no backend shell package.
  ...shellPackage('next-csp'),
  ...shellPackage('next-health'),
  ...shellPackage('next-config'),
  'packages/next-csp/src/index.ts': 'export const ok = 1;',
  'apps/malfe/proxy.ts': "import { ok } from '@bf/next-csp';\nexport const a = ok;",
  'apps/malfe/app/healthz/route.ts': "import { ok } from '@bf/next-health';\nexport const a = ok;",
  'apps/malfe/next.config.ts': "import { ok } from '@bf/next-config';\nexport const a = ok;",
  'apps/malfe/app/bad-next-shell-internals.ts':
    "import { ok } from '../../../packages/next-csp/src/index.js';\nexport const a = ok;",
  'packages/contracts/src/bad-next-shell-internals.ts':
    "import { ok } from '../../next-csp/src/index.js';\nexport const a = ok;",
  'packages/next-csp/src/bad-app-import.ts':
    "import { a } from '../../../apps/malfe/proxy.js';\nexport const b = a;",
  'packages/next-csp/src/bad-nest-shell.ts':
    "import { ok } from '@bf/logging';\nexport const a = ok;",
  'packages/next-health/src/bad-nestjs.ts':
    "import { Controller } from '@nestjs/common';\nexport const a = Controller;",
  'packages/next-config/src/bad-dev-dep.ts': "import ts from 'typescript';\nexport const a = ts;",
  'apps/cpfe/app/bad-nest-shell.ts':
    "import { ok } from '@bf/nest-bootstrap';\nexport const a = ok;",
  [`${S}/bad-next-shell.ts`]: "import { ok } from '@bf/next-csp';\nexport const a = ok;",
  'packages/logging/src/bad-next-shell.ts':
    "import { ok } from '@bf/next-health';\nexport const a = ok;",
  // The proxy of a frontend is production code: a devDependency of its app is not imported there.
  'apps/cpfe/package.json': JSON.stringify({
    name: '@bf/cpfe',
    type: 'module',
    devDependencies: { typescript: '6.0.3' },
  }),
  'apps/cpfe/proxy.ts': "import ts from 'typescript';\nexport const a = ts;",
  // The layer rules hold inside the Nest shell packages as in a backend (ADR-008 item 7).
  'packages/health/src/infrastructure/probe.adapter.ts': 'export const probe = 1;',
  'packages/health/src/queries/check-liveness/bad-infrastructure.controller.ts':
    "import { probe } from '../../infrastructure/probe.adapter.js';\nexport const a = probe;",
  'packages/logging/src/infrastructure/bad-domain-free.adapter.ts': 'export const free = 1;',
  'packages/logging/src/application/bad-infrastructure.service.ts':
    "import { free } from '../infrastructure/bad-domain-free.adapter.js';\nexport const a = free;",

  // Shared kernel (ENF-4, ADR-013). The package does not exist in the repository yet; the tree
  // simulates its path, name and source entry so the rules are proven before the first consumer.
  'packages/kernel/package.json': JSON.stringify({
    name: '@bf/kernel',
    type: 'module',
    exports: { '.': './src/index.ts' },
  }),
  'packages/kernel/src/index.ts': 'export const ok = 1;',
  [`${S}/orders/domain/uses-kernel.ts`]: "import { ok } from '@bf/kernel';\nexport const a = ok;",
  [`${S}/orders/domain/bad-neverthrow.ts`]:
    "import { ok } from 'neverthrow';\nexport const a = ok;",
  [`${S}/orders/domain/bad-library.test.ts`]: "import { z } from 'zod';\nexport const a = z;",
  [`${S}/orders/domain/bad-io.test.ts`]:
    "import { readFileSync } from 'node:fs';\nexport const a = readFileSync;",
  [`${S}/orders/domain/bad-cross-module.test.ts`]:
    "import { invoice } from '../../billing/domain/invoice.aggregate.js';\nexport const a = invoice;",
  [`${S}/orders/domain/bad-imports-test.ts`]:
    "import { t } from './order.aggregate.test.js';\nexport const a = t;",
  [`${S}/orders/commands/place/bad-slice.e2e.test.ts`]:
    "import { cancel } from '../cancel/cancel.command.js';\nexport const a = cancel;",
  [`${S}/orders/domain/cycle-c.test.ts`]:
    "import { d } from './cycle-d.test.js';\nexport const c = d;",
  [`${S}/orders/domain/cycle-d.test.ts`]:
    "import { c } from './cycle-c.test.js';\nexport const d = c;",
  [`${S}/orders/application/bad-openai.service.ts`]:
    "import { ok } from 'openai';\nexport const a = ok;",
  [`${S}/bad-openai-root.ts`]: "import { ok } from 'openai';\nexport const a = ok;",
  [`${S}/orders/application/bad-jose.service.ts`]:
    "import { ok } from 'jose';\nexport const a = ok;",
  [`${S}/bad-jose-root.ts`]: "import { ok } from 'jose';\nexport const a = ok;",
  [`${CP}/routes/application/bad-aws4fetch.service.ts`]:
    "import { ok } from 'aws4fetch';\nexport const a = ok;",
  [`${S}/orders/commands/place/bad-aws4fetch.router.ts`]:
    "import { ok } from 'aws4fetch';\nexport const a = ok;",
  [`${S}/orders/application/bad-qr.service.ts`]: "import { ok } from 'qr';\nexport const a = ok;",
  [`${S}/orders/domain/bad-qr-decode.ts`]:
    "import { ok } from 'qr/decode.js';\nexport const a = ok;",
  // The domain whitelist for packages/ (ADR-013): the kernel is importable, any other package is not
  'packages/contracts/package.json': JSON.stringify({
    name: '@bf/contracts',
    type: 'module',
    exports: { '.': './src/index.ts' },
  }),
  'packages/contracts/src/index.ts': 'export const contracts = 1;',
  [`${S}/orders/domain/bad-contracts.ts`]:
    "import { contracts } from '@bf/contracts';\nexport const a = contracts;",
  [`${S}/orders/domain/bad-contracts.test.ts`]:
    "import { contracts } from '@bf/contracts';\nexport const a = contracts;",
  [`${S}/orders/domain/bad-contracts-relative.ts`]:
    "import { contracts } from '../../../../../packages/contracts/src/index.js';\nexport const a = contracts;",
  'apps/malfe/src/feature/domain/bad-contracts.ts':
    "import { contracts } from '@bf/contracts';\nexport const a = contracts;",

  // The filter toolkit (QRY-6, QRY-7, ADR-014): one package, entries core and zod, built to dist/ like a
  // real install. The tree simulates it, so the rules are proven before a module imports it.
  'packages/query-filter/package.json': JSON.stringify({
    name: '@bf/query-filter',
    type: 'module',
    exports: {
      './core': './dist/core/index.js',
      './zod': './dist/zod/index.js',
      './drizzle': './dist/drizzle/index.js',
    },
  }),
  'packages/query-filter/dist/core/index.js': 'export const Op = 1;',
  'packages/query-filter/dist/zod/index.js': 'export const toZod = 1;',
  'packages/query-filter/dist/drizzle/index.js': 'export const compile = 1;',
  'packages/query-filter/src/core/index.ts': 'export const Op = 1;',
  'packages/query-filter/src/core/limits.test.ts':
    "import { it } from 'vitest';\nimport { Op } from './index.js';\nexport const t = [it, Op];",
  'packages/query-filter/src/drizzle/binding.test.ts':
    "import { it } from 'vitest';\nimport pg from 'pg';\nimport { sql } from 'drizzle-orm';\nimport { Op } from '../core/index.js';\nexport const t = [it, pg, sql, Op];",
  'packages/query-filter/src/zod/to-zod.ts':
    "import { z } from 'zod';\nimport { Op } from '../core/index.js';\nexport const a = [z, Op];",
  'packages/query-filter/src/zod/to-zod.test.ts':
    "import { it } from 'vitest';\nimport { z } from 'zod';\nimport { a } from './to-zod.js';\nexport const t = [it, z, a];",
  // legal: core from every layer but the domain, the zod entry from a router, a request DTO and a test
  [`${S}/orders/queries/find/find.filter-spec.ts`]:
    "import { Op } from '@bf/query-filter/core';\nexport const spec = Op;",
  [`${S}/orders/queries/find/find.request.dto.ts`]:
    "import { toZod } from '@bf/query-filter/zod';\nexport const dto = toZod;",
  [`${S}/orders/queries/find/find.router.ts`]:
    "import { toZod } from '@bf/query-filter/zod';\nexport const router = toZod;",
  [`${S}/orders/queries/find/find.query.ts`]:
    "import { Op } from '@bf/query-filter/core';\nexport const query = Op;",
  [`${S}/orders/application/uses-toolkit-core.service.ts`]:
    "import { Op } from '@bf/query-filter/core';\nexport const a = Op;",
  [`${S}/orders/infrastructure/order-read.adapter.ts`]:
    "import { Op } from '@bf/query-filter/core';\nexport const a = Op;",
  [`${S}/orders/commands/place/place.router.test.ts`]:
    "import { toZod } from '@bf/query-filter/zod';\nexport const t = toZod;",
  // violations
  [`${S}/orders/domain/bad-toolkit-core.ts`]:
    "import { Op } from '@bf/query-filter/core';\nexport const a = Op;",
  [`${S}/orders/domain/bad-toolkit-zod.test.ts`]:
    "import { toZod } from '@bf/query-filter/zod';\nexport const a = toZod;",
  [`${S}/orders/application/bad-toolkit-zod.service.ts`]:
    "import { toZod } from '@bf/query-filter/zod';\nexport const a = toZod;",
  [`${S}/orders/infrastructure/bad-toolkit-zod.adapter.ts`]:
    "import { toZod } from '@bf/query-filter/zod';\nexport const a = toZod;",
  [`${S}/orders/queries/find/bad-toolkit-zod.filter-spec.ts`]:
    "import { toZod } from '@bf/query-filter/zod';\nexport const a = toZod;",
  [`${S}/orders/queries/find/bad-toolkit-zod.query-handler.ts`]:
    "import { toZod } from '@bf/query-filter/zod';\nexport const a = toZod;",
  'packages/query-filter/src/core/bad-library.ts': "import { z } from 'zod';\nexport const a = z;",
  'packages/query-filter/src/core/bad-library.test.ts':
    "import { z } from 'zod';\nexport const a = z;",
  'packages/query-filter/src/core/bad-entry.ts':
    "import { a } from '../zod/to-zod.js';\nexport const b = a;",
  'packages/query-filter/src/zod/bad-library.ts':
    "import { ok } from 'neverthrow';\nexport const a = ok;",
  'packages/query-filter/src/zod/bad-vitest.ts':
    "import { it } from 'vitest';\nexport const a = it;",
  'packages/query-filter/src/zod/bad-library.test.ts':
    "import { ok } from 'neverthrow';\nexport const a = ok;",
  'packages/query-filter/src/zod/bad-drizzle-entry.ts':
    "import { a } from '../drizzle/compile.js';\nexport const b = a;",
  'packages/query-filter/src/drizzle/compile.ts':
    "import { sql } from 'drizzle-orm';\nimport { Op } from '../core/index.js';\nexport const a = [sql, Op];",
  'packages/query-filter/src/drizzle/bad-library.ts':
    "import { z } from 'zod';\nexport const a = z;",
  'packages/query-filter/src/drizzle/bad-pg.ts': "import pg from 'pg';\nexport const a = pg;",
  'packages/query-filter/src/drizzle/bad-vitest.ts':
    "import { it } from 'vitest';\nexport const a = it;",
  'packages/query-filter/src/drizzle/bad-library.test.ts':
    "import { z } from 'zod';\nexport const a = z;",
  // legal: the drizzle entry from infrastructure, a compiler from the public/ of another module imported by
  // infrastructure, a spec from any layer but the domain
  [`${S}/orders/infrastructure/find-orders.filter-binding.ts`]:
    "import { compile } from '@bf/query-filter/drizzle';\nexport const a = compile;",
  [`${S}/billing/public/invoice.filter-compiler.ts`]: 'export const a = 1;',
  [`${S}/billing/public/invoice.filter-spec.ts`]:
    "import { Op } from '@bf/query-filter/core';\nexport const spec = Op;",
  [`${S}/orders/infrastructure/uses-billing-compiler.adapter.ts`]:
    "import { a } from '../../billing/public/invoice.filter-compiler.js';\nexport const b = a;",
  [`${S}/orders/application/uses-billing-spec.service.ts`]:
    "import { spec } from '../../billing/public/invoice.filter-spec.js';\nexport const a = spec;",
  [`${S}/orders/queries/find/find.e2e.test.ts`]:
    "import { compile } from '@bf/query-filter/drizzle';\nexport const t = compile;",
  // violations
  [`${S}/orders/domain/bad-toolkit-drizzle.ts`]:
    "import { compile } from '@bf/query-filter/drizzle';\nexport const a = compile;",
  [`${S}/orders/application/bad-toolkit-drizzle.service.ts`]:
    "import { compile } from '@bf/query-filter/drizzle';\nexport const a = compile;",
  [`${S}/orders/queries/find/bad-toolkit-drizzle.router.ts`]:
    "import { compile } from '@bf/query-filter/drizzle';\nexport const a = compile;",
  [`${S}/orders/queries/find/bad-toolkit-drizzle.query-handler.ts`]:
    "import { compile } from '@bf/query-filter/drizzle';\nexport const a = compile;",
  [`${S}/orders/queries/find/bad-toolkit-drizzle.filter-spec.ts`]:
    "import { compile } from '@bf/query-filter/drizzle';\nexport const a = compile;",
  [`${S}/billing/public/bad-drizzle.filter-compiler.ts`]:
    "import { compile } from '@bf/query-filter/drizzle';\nexport const a = compile;",
  [`${S}/orders/application/bad-billing-compiler.service.ts`]:
    "import { a } from '../../billing/public/invoice.filter-compiler.js';\nexport const b = a;",
  [`${S}/orders/queries/find/bad-billing-compiler.router.ts`]:
    "import { a } from '../../../billing/public/invoice.filter-compiler.js';\nexport const b = a;",
  'packages/query-filter/src/drizzle/bad-zod-entry.ts':
    "import { a } from '../zod/to-zod.js';\nexport const b = a;",
  'packages/query-filter/src/zod/bad-app.ts': `import { order } from '../../../../apps/malbe/src/orders/domain/order.aggregate.js';\nexport const a = order;`,

  // The DB settings package (ADR-018): infrastructure and the composition root may import it, the domain and the
  // application layer may not. The tree simulates a package built to dist/, like a real install.
  'packages/db-utils/package.json': JSON.stringify({
    name: '@bf/db-utils',
    type: 'module',
    exports: { '.': './dist/index.js' },
  }),
  'packages/db-utils/dist/index.js': 'export const readDbConfig = 1;',
  // The test database helper (ADR-015): a test file may import it, nothing else may. The tree simulates a package
  // built to dist/, like a real install.
  'packages/test-db/package.json': JSON.stringify({
    name: '@bf/test-db',
    type: 'module',
    exports: { '.': './dist/index.js' },
  }),
  'packages/test-db/dist/index.js': 'export const openTestSchema = 1;',
  'packages/test-db/src/index.ts': 'export const openTestSchema = 1;',
  'packages/test-db/src/uses-own-index.ts':
    "import { openTestSchema } from './index.js';\nexport const a = openTestSchema;",
  [`${S}/orders/infrastructure/order.repository.e2e.test.ts`]:
    "import { openTestSchema } from '@bf/test-db';\nexport const t = openTestSchema;",
  'packages/contracts/src/uses-test-db.e2e.test.ts':
    "import { openTestSchema } from '@bf/test-db';\nexport const t = openTestSchema;",
  [`${S}/orders/infrastructure/bad-test-db.adapter.ts`]:
    "import { openTestSchema } from '@bf/test-db';\nexport const a = openTestSchema;",
  [`${S}/orders/application/bad-test-db.service.ts`]:
    "import { openTestSchema } from '@bf/test-db';\nexport const a = openTestSchema;",
  [`${S}/bad-test-db-root.ts`]:
    "import { openTestSchema } from '@bf/test-db';\nexport const a = openTestSchema;",
  'packages/contracts/src/bad-test-db-fixture.ts':
    "import { openTestSchema } from '@bf/test-db';\nexport const a = openTestSchema;",
  'packages/query-filter/src/bad-test-db-relative.ts':
    "import { openTestSchema } from '../../test-db/dist/index.js';\nexport const a = openTestSchema;",
  [`${S}/orders/infrastructure/db.config.ts`]:
    "import { readDbConfig } from '@bf/db-utils';\nexport const a = readDbConfig;",
  [`${S}/db-root.config.ts`]:
    "import { readDbConfig } from '@bf/db-utils';\nexport const a = readDbConfig;",
  [`${S}/orders/domain/bad-db-utils.ts`]:
    "import { readDbConfig } from '@bf/db-utils';\nexport const a = readDbConfig;",
  [`${S}/orders/domain/bad-db-utils.test.ts`]:
    "import { readDbConfig } from '@bf/db-utils';\nexport const a = readDbConfig;",
  [`${S}/orders/application/bad-db-utils.service.ts`]:
    "import { readDbConfig } from '@bf/db-utils';\nexport const a = readDbConfig;",
  [`${S}/orders/application/ports/bad-db-utils.port.ts`]:
    "import { readDbConfig } from '@bf/db-utils';\nexport const a = readDbConfig;",
  [`${S}/orders/queries/find/bad-db-utils.query-handler.ts`]:
    "import { readDbConfig } from '@bf/db-utils';\nexport const a = readDbConfig;",

  // Filter specs, bindings, public/ and what a DTO imports (ADR-014). The core entry and zod resolve to dist/ as above.
  [`${S}/orders/domain/order-status.enum.ts`]: 'export const status = 1;',
  // legal: an enum in domain/ is a domain file, not a contract file; the DTO import rule does not judge it
  [`${S}/orders/domain/order-kind.enum.ts`]:
    "import { status } from './order-status.enum.js';\nexport const kind = status;",
  [`${S}/orders/helper.ts`]: 'export const helper = 1;',
  [`${S}/orders/queries/find/status.enum.ts`]: 'export const status = 1;',
  'packages/contracts/src/orders/status.enum.ts': 'export const status = 1;',
  [`${S}/orders/public/order.facade.ts`]: 'export const facade = 1;',
  [`${S}/orders/public/order.filter-spec.ts`]:
    "import { Op } from '@bf/query-filter/core';\nexport const spec = Op;",
  [`${S}/orders/infrastructure/order.filter-compiler.ts`]:
    "import { compile } from '@bf/query-filter/drizzle';\nexport const a = compile;",
  [`${S}/billing/infrastructure/invoice.filter-compiler.ts`]: 'export const a = 1;',
  // legal: a spec reaches the core entry, other specs (own slice, public/, another module's public/) and enum files
  [`${S}/orders/queries/find/composed.filter-spec.ts`]: [
    "import '@bf/query-filter/core';",
    "import './find.filter-spec.js';",
    "import '../../public/order.filter-spec.js';",
    "import '../../../billing/public/invoice.filter-spec.js';",
    "import './status.enum.js';",
    "import '../../../../../../packages/contracts/src/orders/status.enum.js';",
  ].join('\n'),
  // legal: application, adapters and infrastructure read a spec
  [`${S}/orders/application/ports/find-orders.port.ts`]:
    "import { spec } from '../../queries/find/find.filter-spec.js';\nexport const port = spec;",
  [`${S}/orders/queries/find/uses-spec.query-handler.ts`]:
    "import { spec } from './find.filter-spec.js';\nexport const a = spec;",
  [`${S}/orders/queries/find/uses-spec.router.ts`]:
    "import { spec } from './find.filter-spec.js';\nexport const a = spec;",
  [`${S}/orders/infrastructure/uses-spec.adapter.ts`]:
    "import { spec } from '../queries/find/find.filter-spec.js';\nexport const a = spec;",
  // legal: public/ reaches other public/ files, the core entry, specs and enum files; a compiler there re-exports
  // the one in its own infrastructure/
  [`${S}/orders/public/composed.filter-spec.ts`]: [
    "import '@bf/query-filter/core';",
    "import './order.filter-spec.js';",
    "import '../queries/find/find.filter-spec.js';",
    "import '../queries/find/status.enum.js';",
  ].join('\n'),
  [`${S}/orders/public/order.filter-compiler.ts`]:
    "export { a } from '../infrastructure/order.filter-compiler.js';",
  // legal: a DTO reaches other contract files outside domain/, a public spec of another module, the toolkit core and
  // zod entries, zod and the enum files of the contracts package
  [`${S}/orders/queries/find/composed.request.dto.ts`]: [
    "import './find.request.dto.js';",
    "import './find.filter-spec.js';",
    "import './status.enum.js';",
    "import '../../dtos/order.response.dto.js';",
    "import '../../../billing/public/invoice.filter-spec.js';",
    "import '@bf/query-filter/core';",
    "import '@bf/query-filter/zod';",
    "import 'zod';",
    "import '../../../../../../packages/contracts/src/orders/status.enum.js';",
  ].join('\n'),
  [`${S}/orders/dtos/composed.response.dto.ts`]: [
    "import './order.response.dto.js';",
    "import '../queries/find/status.enum.js';",
  ].join('\n'),
  // violations: the domain imports no spec and no public/
  [`${S}/orders/domain/bad-slice-spec.ts`]:
    "import { spec } from '../queries/find/find.filter-spec.js';\nexport const a = spec;",
  [`${S}/orders/domain/bad-public-spec.ts`]:
    "import { spec } from '../../billing/public/invoice.filter-spec.js';\nexport const a = spec;",
  [`${S}/orders/domain/bad-own-public.ts`]:
    "import { facade } from '../public/order.facade.js';\nexport const a = facade;",
  // violations: a spec is a leaf
  [`${S}/orders/queries/find/bad-infrastructure.filter-spec.ts`]:
    "import { repo } from '../../infrastructure/order.repository.js';\nexport const a = repo;",
  [`${S}/orders/queries/find/bad-domain-enum.filter-spec.ts`]:
    "import { status } from '../../domain/order-status.enum.js';\nexport const a = status;",
  [`${S}/orders/queries/find/bad-helper.filter-spec.ts`]:
    "import { helper } from '../../helper.js';\nexport const a = helper;",
  [`${S}/orders/queries/find/bad-dto.filter-spec.ts`]:
    "import { dto } from './find.request.dto.js';\nexport const a = dto;",
  // violations: a binding lives in infrastructure/
  [`${S}/orders/queries/find/bad-location.filter-binding.ts`]:
    "import { Op } from '@bf/query-filter/core';\nexport const a = Op;",
  [`${S}/orders/application/bad-location.filter-binding.ts`]:
    "import { Op } from '@bf/query-filter/core';\nexport const a = Op;",
  // violations: public/ is narrow
  [`${S}/orders/public/bad-domain.facade.ts`]:
    "import { order } from '../domain/order.aggregate.js';\nexport const a = order;",
  [`${S}/orders/public/bad-application.facade.ts`]:
    "import { port } from '../application/ports/order.port.js';\nexport const a = port;",
  [`${S}/orders/public/bad-infrastructure.facade.ts`]:
    "import { a } from '../infrastructure/order.filter-compiler.js';\nexport const b = a;",
  [`${S}/orders/public/bad-repository.filter-compiler.ts`]:
    "import { repo } from '../infrastructure/order.repository.js';\nexport const a = repo;",
  [`${S}/orders/public/bad-foreign.filter-compiler.ts`]:
    "export { a } from '../../billing/infrastructure/invoice.filter-compiler.js';",
  // violations: what a DTO imports
  [`${S}/orders/queries/find/bad-domain-enum.request.dto.ts`]:
    "import { status } from '../../domain/order-status.enum.js';\nexport const a = status;",
  [`${S}/orders/queries/find/bad-plain-file.request.dto.ts`]:
    "import { helper } from '../../helper.js';\nexport const a = helper;",
  [`${S}/orders/queries/find/bad-contracts-index.request.dto.ts`]:
    "import { contracts } from '@bf/contracts';\nexport const a = contracts;",
  [`${S}/orders/queries/find/bad-plain-file.enum.ts`]:
    "import { helper } from '../../helper.js';\nexport const a = helper;",
  [`${S}/orders/dtos/bad-plain-file.response.dto.ts`]:
    "import { helper } from '../helper.js';\nexport const a = helper;",

  // What the kernel itself may import (ADR-013): neverthrow, and vitest in a test file
  'packages/kernel/src/uses-neverthrow.ts':
    "import { ok } from 'neverthrow';\nexport const a = ok;",
  'packages/kernel/src/result.test.ts':
    "import { it } from 'vitest';\nimport { ok } from 'neverthrow';\nexport const t = [it, ok];",
  'packages/kernel/src/bad-library.ts': "import { z } from 'zod';\nexport const a = z;",
  'packages/kernel/src/bad-vitest.ts': "import { it } from 'vitest';\nexport const a = it;",
  'packages/kernel/src/bad-library.test.ts': "import { z } from 'zod';\nexport const a = z;",
  'packages/kernel/src/bad-contracts.ts':
    "import { contracts } from '@bf/contracts';\nexport const a = contracts;",
  'packages/kernel/src/bad-backend.ts': `import { order } from '../../../apps/malbe/src/orders/domain/order.aggregate.js';\nexport const a = order;`,
};

const expected: Array<[rule: string, from: string]> = [
  ['dep-2-domain-is-innermost', `${S}/orders/domain/bad-application.ts`],
  ['dep-2-domain-is-innermost', `${S}/orders/domain/bad-infrastructure.ts`],
  ['dep-3-domain-no-libraries', `${S}/orders/domain/bad-library.ts`],
  ['dep-3-domain-no-io', `${S}/orders/domain/bad-io.ts`],
  ['dep-2-application-no-outer-layers', `${S}/orders/application/bad-infrastructure.service.ts`],
  ['dep-2-infrastructure-only-ports', `${S}/orders/infrastructure/bad-application.adapter.ts`],
  ['dep-2-adapters-no-domain-no-infrastructure', `${S}/orders/commands/place/bad-domain.router.ts`],
  [
    'dep-2-adapters-no-domain-no-infrastructure',
    `${S}/orders/commands/place/bad-domain.procedure.ts`,
  ],
  ['dep-2-adapters-no-domain-no-infrastructure', `${S}/orders/bad-infrastructure.router.ts`],
  ['dep-5-modules-only-through-public', `${S}/orders/application/bad-cross-module.service.ts`],
  ['dep-8-no-slice-to-slice', `${S}/orders/commands/place/bad-slice.command-handler.ts`],
  ['dep-9-no-circular', `${S}/orders/domain/cycle-a.ts`],
  ['not-to-unresolvable', `${S}/orders/domain/bad-unresolved.ts`],
  ['dep-3-domain-no-libraries', `${S}/orders/domain/bad-neverthrow.ts`],
  ['dep-3-domain-tests-only-vitest', `${S}/orders/domain/bad-library.test.ts`],
  ['dep-3-domain-no-io', `${S}/orders/domain/bad-io.test.ts`],
  ['dep-5-modules-only-through-public', `${S}/orders/domain/bad-cross-module.test.ts`],
  ['tests-are-leaves', `${S}/orders/domain/bad-imports-test.ts`],
  ['dep-8-no-slice-to-slice', `${S}/orders/commands/place/bad-slice.e2e.test.ts`],
  ['dep-9-no-circular', `${S}/orders/domain/cycle-c.test.ts`],
  ['dep-4-openai-only-in-infrastructure', `${S}/orders/application/bad-openai.service.ts`],
  ['dep-4-openai-only-in-infrastructure', `${S}/bad-openai-root.ts`],
  ['dep-4-jose-only-in-infrastructure', `${S}/orders/application/bad-jose.service.ts`],
  ['dep-4-jose-only-in-infrastructure', `${S}/bad-jose-root.ts`],
  ['dep-4-aws4fetch-only-in-infrastructure', `${CP}/routes/application/bad-aws4fetch.service.ts`],
  ['dep-4-aws4fetch-only-in-infrastructure', `${S}/orders/commands/place/bad-aws4fetch.router.ts`],
  ['dep-4-qr-only-in-infrastructure', `${S}/orders/application/bad-qr.service.ts`],
  ['dep-4-qr-only-in-infrastructure', `${S}/orders/domain/bad-qr-decode.ts`],
  [
    'dep-4-pino-only-in-infrastructure-and-module-wiring',
    `${S}/orders/application/bad-pino.service.ts`,
  ],
  [
    'dep-4-pino-only-in-infrastructure-and-module-wiring',
    `${S}/orders/application/bad-nestjs-pino.service.ts`,
  ],
  [
    'dep-4-pino-only-in-infrastructure-and-module-wiring',
    `${S}/orders/commands/place/bad-pino-http.router.ts`,
  ],
  ['dep-4-pino-only-in-infrastructure-and-module-wiring', `${S}/orders/public/bad-pino.facade.ts`],
  ['dep-4-pino-only-in-infrastructure-and-module-wiring', `${S}/orders/domain/bad-pino-logger.ts`],
  ['dep-4-pino-only-in-infrastructure-and-module-wiring', `${S}/bad-pino-root.ts`],
  ['dep-4-pino-only-in-infrastructure-and-module-wiring', `${S}/bad-pino-http-main.ts`],
  ['dep-4-pino-only-in-infrastructure-and-module-wiring', 'packages/kernel/src/bad-pino.ts'],
  ['kernel-is-domain-free', 'packages/kernel/src/bad-backend.ts'],
  ['kernel-is-domain-free', 'packages/kernel/src/bad-contracts.ts'],
  ['kernel-npm-only-neverthrow', 'packages/kernel/src/bad-library.ts'],
  ['kernel-npm-only-neverthrow', 'packages/kernel/src/bad-vitest.ts'],
  ['kernel-tests-only-neverthrow-and-vitest', 'packages/kernel/src/bad-library.test.ts'],
  ['domain-packages-only-kernel', `${S}/orders/domain/bad-contracts.ts`],
  ['domain-packages-only-kernel', `${S}/orders/domain/bad-contracts.test.ts`],
  ['domain-packages-only-kernel', `${S}/orders/domain/bad-contracts-relative.ts`],
  ['domain-packages-only-kernel', 'apps/malfe/src/feature/domain/bad-contracts.ts'],
  ['db-utils-not-in-domain-or-application', `${S}/orders/domain/bad-db-utils.ts`],
  ['db-utils-not-in-domain-or-application', `${S}/orders/domain/bad-db-utils.test.ts`],
  ['db-utils-not-in-domain-or-application', `${S}/orders/application/bad-db-utils.service.ts`],
  ['db-utils-not-in-domain-or-application', `${S}/orders/application/ports/bad-db-utils.port.ts`],
  [
    'db-utils-not-in-domain-or-application',
    `${S}/orders/queries/find/bad-db-utils.query-handler.ts`,
  ],
  ['test-db-only-from-tests', `${S}/orders/infrastructure/bad-test-db.adapter.ts`],
  ['test-db-only-from-tests', `${S}/orders/application/bad-test-db.service.ts`],
  ['test-db-only-from-tests', `${S}/bad-test-db-root.ts`],
  ['test-db-only-from-tests', 'packages/contracts/src/bad-test-db-fixture.ts'],
  ['test-db-only-from-tests', 'packages/query-filter/src/bad-test-db-relative.ts'],
  ['qry-7-domain-no-toolkit', `${S}/orders/domain/bad-toolkit-core.ts`],
  ['qry-7-domain-no-toolkit', `${S}/orders/domain/bad-toolkit-zod.test.ts`],
  ['domain-packages-only-kernel', `${S}/orders/domain/bad-toolkit-core.ts`],
  ['qry-7-zod-entry-only-in-adapters', `${S}/orders/application/bad-toolkit-zod.service.ts`],
  ['qry-7-zod-entry-only-in-adapters', `${S}/orders/infrastructure/bad-toolkit-zod.adapter.ts`],
  ['qry-7-zod-entry-only-in-adapters', `${S}/orders/queries/find/bad-toolkit-zod.filter-spec.ts`],
  ['qry-7-zod-entry-only-in-adapters', `${S}/orders/queries/find/bad-toolkit-zod.query-handler.ts`],
  ['qry-7-domain-no-toolkit', `${S}/orders/domain/bad-toolkit-drizzle.ts`],
  [
    'qry-7-drizzle-entry-only-in-infrastructure',
    `${S}/orders/application/bad-toolkit-drizzle.service.ts`,
  ],
  [
    'qry-7-drizzle-entry-only-in-infrastructure',
    `${S}/orders/queries/find/bad-toolkit-drizzle.router.ts`,
  ],
  [
    'qry-7-drizzle-entry-only-in-infrastructure',
    `${S}/orders/queries/find/bad-toolkit-drizzle.query-handler.ts`,
  ],
  [
    'qry-7-drizzle-entry-only-in-infrastructure',
    `${S}/orders/queries/find/bad-toolkit-drizzle.filter-spec.ts`,
  ],
  [
    'qry-12-filter-compiler-only-from-infrastructure',
    `${S}/orders/application/bad-billing-compiler.service.ts`,
  ],
  [
    'qry-12-filter-compiler-only-from-infrastructure',
    `${S}/orders/queries/find/bad-billing-compiler.router.ts`,
  ],
  [
    'qry-7-drizzle-entry-only-in-infrastructure',
    `${S}/billing/public/bad-drizzle.filter-compiler.ts`,
  ],
  ['qry-6-drizzle-entry-only-drizzle-orm', 'packages/query-filter/src/drizzle/bad-library.ts'],
  ['qry-6-drizzle-entry-only-drizzle-orm', 'packages/query-filter/src/drizzle/bad-pg.ts'],
  ['qry-6-drizzle-entry-only-drizzle-orm', 'packages/query-filter/src/drizzle/bad-vitest.ts'],
  [
    'qry-6-drizzle-tests-only-drizzle-orm-pg-and-vitest',
    'packages/query-filter/src/drizzle/bad-library.test.ts',
  ],
  ['qry-6-core-no-libraries', 'packages/query-filter/src/core/bad-library.ts'],
  ['qry-6-core-tests-only-vitest', 'packages/query-filter/src/core/bad-library.test.ts'],
  ['qry-6-entries-are-independent', 'packages/query-filter/src/core/bad-entry.ts'],
  ['qry-6-zod-entry-only-zod', 'packages/query-filter/src/zod/bad-library.ts'],
  ['qry-6-zod-entry-only-zod', 'packages/query-filter/src/zod/bad-vitest.ts'],
  ['qry-6-zod-tests-only-zod-and-vitest', 'packages/query-filter/src/zod/bad-library.test.ts'],
  ['qry-6-entries-are-independent', 'packages/query-filter/src/zod/bad-drizzle-entry.ts'],
  ['qry-6-entries-are-independent', 'packages/query-filter/src/drizzle/bad-zod-entry.ts'],
  ['qry-6-toolkit-no-apps', 'packages/query-filter/src/zod/bad-app.ts'],
  ['dep-2-domain-no-filter-spec', `${S}/orders/domain/bad-slice-spec.ts`],
  ['dep-2-domain-no-filter-spec', `${S}/orders/domain/bad-public-spec.ts`],
  ['dep-2-domain-no-public', `${S}/orders/domain/bad-public-spec.ts`],
  ['dep-2-domain-no-public', `${S}/orders/domain/bad-own-public.ts`],
  ['qry-filter-spec-is-leaf', `${S}/orders/queries/find/bad-infrastructure.filter-spec.ts`],
  ['qry-filter-spec-is-leaf', `${S}/orders/queries/find/bad-domain-enum.filter-spec.ts`],
  ['qry-filter-spec-is-leaf', `${S}/orders/queries/find/bad-helper.filter-spec.ts`],
  ['qry-filter-spec-is-leaf', `${S}/orders/queries/find/bad-dto.filter-spec.ts`],
  [
    'qry-filter-binding-only-in-infrastructure',
    `${S}/orders/queries/find/bad-location.filter-binding.ts`,
  ],
  [
    'qry-filter-binding-only-in-infrastructure',
    `${S}/orders/application/bad-location.filter-binding.ts`,
  ],
  ['qry-public-only-contract-files', `${S}/orders/public/bad-domain.facade.ts`],
  ['qry-public-only-contract-files', `${S}/orders/public/bad-application.facade.ts`],
  ['qry-public-only-contract-files', `${S}/orders/public/bad-infrastructure.facade.ts`],
  [
    'qry-public-compiler-reexports-own-infrastructure',
    `${S}/orders/public/bad-repository.filter-compiler.ts`,
  ],
  [
    'qry-public-compiler-reexports-own-infrastructure',
    `${S}/orders/public/bad-foreign.filter-compiler.ts`,
  ],
  ['dep-5-modules-only-through-public', `${S}/orders/public/bad-foreign.filter-compiler.ts`],
  [
    'dep-2-adapters-no-domain-no-infrastructure',
    `${S}/orders/queries/find/bad-domain-enum.request.dto.ts`,
  ],
  [
    'contracts-dto-imports-only-contract-files',
    `${S}/orders/queries/find/bad-domain-enum.request.dto.ts`,
  ],
  [
    'contracts-dto-imports-only-contract-files',
    `${S}/orders/queries/find/bad-plain-file.request.dto.ts`,
  ],
  [
    'contracts-dto-imports-only-contract-files',
    `${S}/orders/queries/find/bad-contracts-index.request.dto.ts`,
  ],
  ['contracts-dto-imports-only-contract-files', `${S}/orders/queries/find/bad-plain-file.enum.ts`],
  ['contracts-dto-imports-only-contract-files', `${S}/orders/dtos/bad-plain-file.response.dto.ts`],
  ['apps-do-not-import-each-other', 'apps/malfe/app/bad-app-import.ts'],
  ['contracts-only-dtos-from-backend', 'packages/contracts/src/bad-domain.ts'],
  ['dep-2-domain-is-innermost', `${CP}/routes/domain/bad-infrastructure.ts`],
  [
    'contracts-router-from-its-own-backend',
    'packages/contracts/src/generated/cpbe/bad-other-backend.ts',
  ],
  ['malfe-reads-only-malbe-contracts', 'apps/malfe/app/bad-cp-contracts.ts'],
  ['cpfe-reads-only-cpbe-contracts', 'apps/cpfe/app/bad-mal-contracts.ts'],
  ['shell-packages-only-through-entry-points', `${S}/bad-shell-internals.ts`],
  ['shell-packages-only-through-entry-points', 'packages/contracts/src/bad-shell-internals.ts'],
  ['shell-packages-only-through-entry-points', 'packages/nest-bootstrap/src/bad-shell-dist.ts'],
  ['shell-packages-no-apps', 'packages/logging/src/bad-app-import.ts'],
  ['shell-packages-no-apps', 'packages/database/src/bad-app-import.ts'],
  [
    'shell-packages-only-through-entry-points',
    'packages/database/src/bad-command-bus-internals.ts',
  ],
  ['migrate-plain-node', 'packages/migrate/src/bad-database.ts'],
  ['domain-no-shell-packages', `${S}/orders/domain/bad-command-bus.ts`],
  ['domain-packages-only-kernel', `${S}/orders/domain/bad-command-bus.ts`],
  ['migrate-plain-node', 'packages/migrate/src/bad-nestjs.ts'],
  ['migrate-plain-node', 'packages/migrate/src/bad-nestjs-trpc.ts'],
  ['migrate-plain-node', 'packages/migrate/src/bad-logging.ts'],
  ['domain-no-shell-packages', `${S}/orders/domain/bad-shell.ts`],
  ['domain-packages-only-kernel', `${S}/orders/domain/bad-shell.ts`],
  ['not-to-dev-dep-from-prod', 'packages/logging/src/bad-dev-dep.ts'],
  ['next-shell-packages-only-through-entry-points', 'apps/malfe/app/bad-next-shell-internals.ts'],
  [
    'next-shell-packages-only-through-entry-points',
    'packages/contracts/src/bad-next-shell-internals.ts',
  ],
  ['next-shell-packages-no-apps', 'packages/next-csp/src/bad-app-import.ts'],
  ['next-shell-no-nest', 'packages/next-csp/src/bad-nest-shell.ts'],
  ['next-shell-no-nest', 'packages/next-health/src/bad-nestjs.ts'],
  ['not-to-dev-dep-from-prod', 'packages/next-config/src/bad-dev-dep.ts'],
  ['frontends-no-nest-shell', 'apps/cpfe/app/bad-nest-shell.ts'],
  ['backends-no-next-shell', `${S}/bad-next-shell.ts`],
  ['backends-no-next-shell', 'packages/logging/src/bad-next-shell.ts'],
  ['not-to-dev-dep-from-prod', 'apps/cpfe/proxy.ts'],
  ['dep-4-pino-only-in-infrastructure-and-module-wiring', 'packages/logging/src/bad-pino-entry.ts'],
  ['dep-4-pino-only-in-infrastructure-and-module-wiring', 'packages/health/src/bad-pino.ts'],
  [
    'dep-2-adapters-no-domain-no-infrastructure',
    'packages/health/src/queries/check-liveness/bad-infrastructure.controller.ts',
  ],
  [
    'dep-2-application-no-outer-layers',
    'packages/logging/src/application/bad-infrastructure.service.ts',
  ],
  ['dep-2-adapters-no-domain-no-infrastructure', `${S}/orders/bad-infrastructure.filter.ts`],
  ['dep-2-application-no-outer-layers', `${S}/orders/application/bad-guard.service.ts`],
];

interface Module {
  source: string;
  dependencies: Array<{ resolved: string }>;
}

interface Violation {
  rule: { name: string };
  from: string;
  to: string;
}

interface Cruise {
  violations: Violation[];
  modules: Module[];
}

/**
 * Mirrors a real node_modules entry by entry, so a fixture can add a package the repository does
 * not have (the kernel, a library that is not installed) without touching the real tree. `extra`
 * maps a package name to the directory it links to.
 */
function linkNodeModules(
  real: string,
  into: string,
  extra: Record<string, string>,
  omit: readonly string[] = [],
): void {
  mkdirSync(into, { recursive: true });
  const scopes = new Set(
    [...Object.keys(extra), ...omit].filter((n) => n.startsWith('@')).map((n) => n.split('/')[0]),
  );
  for (const entry of readdirSync(real)) {
    if (scopes.has(entry)) {
      mkdirSync(join(into, entry), { recursive: true });
      for (const inner of readdirSync(join(real, entry))) {
        // a package the tree simulates replaces the real one of the same name (the workspace links of apps/malbe)
        if (`${entry}/${inner}` in extra || omit.includes(`${entry}/${inner}`)) continue;
        symlinkSync(join(real, entry, inner), join(into, entry, inner));
      }
    } else {
      symlinkSync(join(real, entry), join(into, entry));
    }
  }
  for (const [name, target] of Object.entries(extra)) {
    mkdirSync(dirname(join(into, name)), { recursive: true });
    symlinkSync(target, join(into, name));
  }
}

/**
 * A package directory with an entry file, standing in for a library the repository has not
 * installed. `entry` places the file the way real packages ship it, often under dist/.
 */
function stubPackage(dir: string, name: string, entry = 'index.js'): string {
  const path = join(dir, name);
  mkdirSync(dirname(join(path, entry)), { recursive: true });
  writeFileSync(join(path, 'package.json'), JSON.stringify({ name, main: entry }));
  writeFileSync(join(path, entry), 'exports.ok = 1;');
  return path;
}

/**
 * Writes `tree` into a temp directory next to the repository's real config, links the packages
 * it names, runs the real depcruise command over it and returns what it found.
 */
function cruiseTree(
  tree: Record<string, string>,
  links: string[],
  stubs: string[],
): [Cruise, string] {
  const tmp = mkdtempSync(join(tmpdir(), 'bf-boundaries-'));
  for (const [path, content] of Object.entries(tree)) {
    mkdirSync(dirname(join(tmp, path)), { recursive: true });
    writeFileSync(join(tmp, path), content);
  }
  writeFileSync(
    join(tmp, 'apps/malbe/tsconfig.json'),
    readFileSync(join(root, 'apps/malbe/tsconfig.json')),
  );
  writeFileSync(
    join(tmp, 'apps/malbe/package.json'),
    readFileSync(join(root, 'apps/malbe/package.json')),
  );
  const extra: Record<string, string> = {};
  for (const name of links) extra[`@bf/${name}`] = join(tmp, `packages/${name}`);
  for (const name of stubs) {
    // neverthrow ships its entry under dist/, the shape that used to leave the graph
    extra[name] = stubPackage(
      join(tmp, '.stubs/node_modules'),
      name,
      name === 'neverthrow' ? 'dist/index.js' : 'index.js',
    );
  }
  linkNodeModules(join(root, 'node_modules'), join(tmp, 'node_modules'), extra);
  const appNodeModules = join(root, 'apps/malbe/node_modules');
  // the real backend links the real @bf/kernel; the tree must resolve it to its own simulated package instead
  const workspaceExtra = Object.fromEntries(
    Object.entries(extra).filter(([n]) => n.startsWith('@bf/')),
  );
  // @bf/db-utils, @bf/test-db (the CDC delivery test, TEST-5) and the shell packages are real dependencies of the backend,
  // and the fixtures name them as packages that are not installed unless the tree simulates them
  const unsimulated = ['@bf/db-utils', '@bf/test-db', '@bf/migrate', '@bf/nest-bootstrap'].filter(
    (name) => !(name in workspaceExtra),
  );
  linkNodeModules(
    appNodeModules,
    join(tmp, 'apps/malbe/node_modules'),
    workspaceExtra,
    unsimulated,
  );
  // a pnpm package carries its own node_modules; the kernel needs vitest and zod to resolve, the toolkit its own libraries
  linkNodeModules(appNodeModules, join(tmp, 'packages/kernel/node_modules'), {});
  linkNodeModules(
    join(root, 'packages/query-filter/node_modules'),
    join(tmp, 'packages/query-filter/node_modules'),
    {},
  );

  let stdout = '';
  try {
    stdout = execFileSync(
      join(root, 'node_modules/.bin/depcruise'),
      [
        'apps',
        'packages',
        '--config',
        join(root, '.dependency-cruiser.mjs'),
        '--output-type',
        'json',
      ],
      { cwd: tmp, encoding: 'utf8', maxBuffer: 1 << 26 },
    );
  } catch (error) {
    stdout = (error as { stdout: string }).stdout;
  }
  const report = JSON.parse(stdout) as { modules: Module[]; summary: { violations: Violation[] } };
  return [{ violations: report.summary.violations, modules: report.modules }, tmp];
}

describe('dependency-cruiser boundaries', () => {
  let tmp = '';
  let violations: Violation[] = [];
  let modules: Module[] = [];

  before(() => {
    let cruise: Cruise;
    [cruise, tmp] = cruiseTree(
      files,
      [
        'kernel',
        'contracts',
        'query-filter',
        'db-utils',
        'test-db',
        'nest-bootstrap',
        'logging',
        'health',
        'database',
        'command-bus',
        'migrate',
        'next-csp',
        'next-health',
        'next-config',
      ],
      // The backends no longer depend on pino (ADR-008 item 7): the stubs let the legal fixtures resolve it.
      ['neverthrow', 'openai', 'jose', 'aws4fetch', 'qr', 'pino', 'pino-http', 'nestjs-pino'],
    );
    ({ violations, modules } = cruise);
  });

  after(() => rmSync(tmp, { recursive: true, force: true }));

  for (const [rule, from] of expected) {
    it(`${rule} fires on ${from}`, () => {
      assert.ok(
        violations.some((v) => v.rule.name === rule && v.from === from),
        `expected ${rule} on ${from}; got ${JSON.stringify(violations.map((v) => [v.rule.name, v.from]))}`,
      );
    });
  }

  // Without this the legal kernel fixture could pass because the checker never saw the import.
  it('sees the domain import of the shared kernel and finds it legal', () => {
    const domainFile = modules.find((m) => m.source === `${S}/orders/domain/uses-kernel.ts`);
    assert.ok(domainFile?.dependencies.some((d) => d.resolved === 'packages/kernel/src/index.ts'));
  });

  // Same reason: a rule that allows an import must have been shown that import.
  it('sees the kernel importing neverthrow, which ships from dist/, and finds it legal', () => {
    const kernelFile = modules.find((m) => m.source === 'packages/kernel/src/uses-neverthrow.ts');
    assert.ok(
      kernelFile?.dependencies.some((d) => /(^|\/)node_modules\/neverthrow\//.test(d.resolved)),
    );
  });

  // The same reason for the toolkit: the zod entry of a package built to dist/ must show in the graph.
  it('sees the router import of the toolkit zod entry in dist/ and finds it legal', () => {
    const router = modules.find((m) => m.source === `${S}/orders/queries/find/find.router.ts`);
    assert.ok(
      router?.dependencies.some((d) => d.resolved === 'packages/query-filter/dist/zod/index.js'),
    );
  });

  it('sees the application import of the toolkit core entry in dist/ and finds it legal', () => {
    const service = modules.find(
      (m) => m.source === `${S}/orders/application/uses-toolkit-core.service.ts`,
    );
    assert.ok(
      service?.dependencies.some((d) => d.resolved === 'packages/query-filter/dist/core/index.js'),
    );
  });

  it('sees the infrastructure import of the toolkit drizzle entry in dist/ and finds it legal', () => {
    const binding = modules.find(
      (m) => m.source === `${S}/orders/infrastructure/find-orders.filter-binding.ts`,
    );
    assert.ok(
      binding?.dependencies.some(
        (d) => d.resolved === 'packages/query-filter/dist/drizzle/index.js',
      ),
    );
  });

  it('sees the import of another module compiler from infrastructure and finds it legal', () => {
    const adapter = modules.find(
      (m) => m.source === `${S}/orders/infrastructure/uses-billing-compiler.adapter.ts`,
    );
    assert.ok(
      adapter?.dependencies.some(
        (d) => d.resolved === `${S}/billing/public/invoice.filter-compiler.ts`,
      ),
    );
  });

  // ADR-014: the legal fixtures of the specs, public/ and DTO rules must have been seen, or they would pass vacuously.
  const resolvedOf = (source: string) =>
    modules.find((m) => m.source === source)?.dependencies.map((d) => d.resolved) ?? [];

  it('sees the imports of a spec, a public compiler and a DTO and finds them legal', () => {
    assert.deepEqual(resolvedOf(`${S}/orders/public/order.filter-compiler.ts`), [
      `${S}/orders/infrastructure/order.filter-compiler.ts`,
    ]);
    for (const source of [
      `${S}/orders/queries/find/composed.filter-spec.ts`,
      `${S}/orders/queries/find/composed.request.dto.ts`,
    ]) {
      const resolved = resolvedOf(source);
      for (const target of [
        `${S}/orders/queries/find/find.filter-spec.ts`,
        `${S}/billing/public/invoice.filter-spec.ts`,
        `${S}/orders/queries/find/status.enum.ts`,
        'packages/contracts/src/orders/status.enum.ts',
        'packages/query-filter/dist/core/index.js',
      ]) {
        assert.ok(resolved.includes(target), `${source} should import ${target}: ${resolved}`);
      }
    }
    const dto = resolvedOf(`${S}/orders/queries/find/composed.request.dto.ts`);
    for (const target of [
      `${S}/orders/queries/find/find.request.dto.ts`,
      `${S}/orders/dtos/order.response.dto.ts`,
      'packages/query-filter/dist/zod/index.js',
    ]) {
      assert.ok(dto.includes(target), `the DTO should import ${target}: ${dto}`);
    }
    assert.ok(
      dto.some((d) => /(^|\/)node_modules\/zod\//.test(d)),
      `the DTO should import zod: ${dto}`,
    );
  });

  it('sees the infrastructure import of @bf/db-utils in dist/ and finds it legal', () => {
    const config = modules.find((m) => m.source === `${S}/orders/infrastructure/db.config.ts`);
    assert.ok(config?.dependencies.some((d) => d.resolved === 'packages/db-utils/dist/index.js'));
  });

  it('sees the test file imports of @bf/test-db in dist/ and finds them legal', () => {
    for (const source of [
      `${S}/orders/infrastructure/order.repository.e2e.test.ts`,
      'packages/contracts/src/uses-test-db.e2e.test.ts',
    ]) {
      const testFile = modules.find((m) => m.source === source);
      assert.ok(
        testFile?.dependencies.some((d) => d.resolved === 'packages/test-db/dist/index.js'),
        source,
      );
    }
    const own = modules.find((m) => m.source === 'packages/test-db/src/uses-own-index.ts');
    assert.ok(own?.dependencies.some((d) => d.resolved === 'packages/test-db/src/index.ts'));
  });

  // ADR-008 item 7: the legal imports of a shell package entry must have been seen, or they would pass vacuously.
  it('sees the imports of the shell package entries in dist/ and finds them legal', () => {
    assert.deepEqual(resolvedOf(`${S}/main.ts`), ['packages/nest-bootstrap/dist/index.js']);
    assert.deepEqual(resolvedOf('apps/malbe/scripts/migrate.ts'), [
      'packages/migrate/dist/index.js',
    ]);
    assert.deepEqual(resolvedOf('packages/nest-bootstrap/src/shell.module.ts').sort(), [
      'packages/health/dist/index.js',
      'packages/logging/dist/index.js',
    ]);
    assert.deepEqual(resolvedOf('packages/migrate/src/migrate.ts'), [
      'packages/db-utils/dist/index.js',
    ]);
  });

  // ADR-008 item 8: the same for the frontend shell packages.
  it('sees the imports of the frontend shell package entries in dist/ and finds them legal', () => {
    assert.deepEqual(resolvedOf('apps/malfe/proxy.ts'), ['packages/next-csp/dist/index.js']);
    assert.deepEqual(resolvedOf('apps/malfe/app/healthz/route.ts'), [
      'packages/next-health/dist/index.js',
    ]);
    assert.deepEqual(resolvedOf('apps/malfe/next.config.ts'), [
      'packages/next-config/dist/index.js',
    ]);
  });

  it('reports nothing on the legal imports', () => {
    const legal = new Set(Object.keys(files).filter((p) => !expected.some(([, f]) => f === p)));
    const falsePositives = violations.filter(
      (v) => legal.has(v.from) && !/cycle-|bad-/.test(v.from),
    );
    assert.deepEqual(falsePositives, []);
  });
});

// ADR-013: a package that exports from dist/ must not drop out of the graph. The same rules are
// proven on a tree where the kernel and the contracts both resolve to a built file.
describe('dependency-cruiser boundaries with packages exported from dist/', () => {
  const dist = (name: string): Record<string, string> => ({
    [`packages/${name}/package.json`]: JSON.stringify({
      name: `@bf/${name}`,
      type: 'module',
      exports: { '.': './dist/index.js' },
    }),
    // the build output imports a library the kernel may not: it is a leaf, so nothing reads it
    [`packages/${name}/dist/index.js`]: "import 'zod';\nexport const ok = 1;",
  });
  const tree: Record<string, string> = {
    ...dist('kernel'),
    ...dist('contracts'),
    [`${S}/orders/domain/uses-kernel.ts`]: "import { ok } from '@bf/kernel';\nexport const a = ok;",
    [`${S}/orders/domain/bad-contracts.ts`]:
      "import { ok } from '@bf/contracts';\nexport const a = ok;",
  };
  let tmp = '';
  let cruise: Cruise = { violations: [], modules: [] };

  before(() => {
    [cruise, tmp] = cruiseTree(tree, ['kernel', 'contracts'], []);
  });

  after(() => rmSync(tmp, { recursive: true, force: true }));

  it('sees the domain import of the kernel in dist/ and finds it legal', () => {
    const domainFile = cruise.modules.find((m) => m.source === `${S}/orders/domain/uses-kernel.ts`);
    assert.ok(domainFile?.dependencies.some((d) => d.resolved === 'packages/kernel/dist/index.js'));
    assert.deepEqual(
      cruise.violations.filter((v) => v.from === `${S}/orders/domain/uses-kernel.ts`),
      [],
    );
  });

  it('rejects the domain import of the contracts in dist/', () => {
    assert.ok(
      cruise.violations.some(
        (v) =>
          v.rule.name === 'domain-packages-only-kernel' &&
          v.from === `${S}/orders/domain/bad-contracts.ts` &&
          v.to === 'packages/contracts/dist/index.js',
      ),
      JSON.stringify(cruise.violations.map((v) => [v.rule.name, v.from, v.to])),
    );
  });

  it('keeps dist/ a leaf: what the build output imports is not judged', () => {
    assert.deepEqual(
      cruise.violations.filter((v) => v.from.startsWith('packages/')),
      [],
    );
  });
});

// ADR-014: the toolkit is imported by a name the checker cannot resolve (not installed, not built). The rules
// read the name too, so the import is judged although the file behind it is not there.
describe('dependency-cruiser boundaries with the toolkit not installed', () => {
  const tree: Record<string, string> = {
    [`${S}/orders/domain/bad-db-utils.ts`]:
      "import { readDbConfig } from '@bf/db-utils';\nexport const a = readDbConfig;",
    [`${S}/orders/application/bad-db-utils.service.ts`]:
      "import { readDbConfig } from '@bf/db-utils';\nexport const a = readDbConfig;",
    [`${S}/orders/application/bad-test-db.service.ts`]:
      "import { openTestSchema } from '@bf/test-db';\nexport const a = openTestSchema;",
    [`${S}/orders/infrastructure/legal-test-db.e2e.test.ts`]:
      "import { openTestSchema } from '@bf/test-db';\nexport const t = openTestSchema;",
    [`${S}/orders/domain/bad-toolkit-core.ts`]:
      "import { Op } from '@bf/query-filter/core';\nexport const a = Op;",
    [`${S}/orders/domain/bad-shell-by-name.ts`]:
      "import { LOGGER } from '@bf/logging';\nexport const a = LOGGER;",
    [`${S}/bad-next-shell-by-name.ts`]:
      "import { proxy } from '@bf/next-csp';\nexport const a = proxy;",
    'apps/malfe/app/bad-nest-shell-by-name.ts':
      "import { bootstrap } from '@bf/nest-bootstrap';\nexport const a = bootstrap;",
    [`${S}/orders/application/bad-toolkit-zod.service.ts`]:
      "import { toZod } from '@bf/query-filter/zod';\nexport const a = toZod;",
    [`${S}/orders/queries/find/find.request.dto.ts`]:
      "import { toZod } from '@bf/query-filter/zod';\nexport const dto = toZod;",
    [`${S}/orders/domain/bad-toolkit-drizzle.ts`]:
      "import { compile } from '@bf/query-filter/drizzle';\nexport const a = compile;",
    [`${S}/orders/application/bad-toolkit-drizzle.service.ts`]:
      "import { compile } from '@bf/query-filter/drizzle';\nexport const a = compile;",
    [`${S}/orders/infrastructure/find-orders.filter-binding.ts`]:
      "import { compile } from '@bf/query-filter/drizzle';\nexport const a = compile;",
    [`${S}/orders/queries/find/find.filter-spec.ts`]:
      "import { Op } from '@bf/query-filter/core';\nexport const spec = Op;",
    [`${S}/orders/queries/find/bad-toolkit-zod.filter-spec.ts`]:
      "import { toZod } from '@bf/query-filter/zod';\nexport const a = toZod;",
  };
  let tmp = '';
  let cruise: Cruise = { violations: [], modules: [] };

  before(() => {
    [cruise, tmp] = cruiseTree(tree, [], []);
  });

  after(() => rmSync(tmp, { recursive: true, force: true }));

  const fires = (rule: string, from: string) =>
    cruise.violations.some((v) => v.rule.name === rule && v.from === from);

  it('rejects @bf/db-utils in the domain and the application layer by name', () => {
    assert.ok(fires('db-utils-not-in-domain-or-application', `${S}/orders/domain/bad-db-utils.ts`));
    assert.ok(
      fires(
        'db-utils-not-in-domain-or-application',
        `${S}/orders/application/bad-db-utils.service.ts`,
      ),
    );
  });

  it('rejects @bf/test-db outside a test file by name and lets a test file import it', () => {
    assert.ok(fires('test-db-only-from-tests', `${S}/orders/application/bad-test-db.service.ts`));
    assert.ok(
      !fires('test-db-only-from-tests', `${S}/orders/infrastructure/legal-test-db.e2e.test.ts`),
    );
  });

  it('rejects a shell package in the domain by name', () => {
    assert.ok(fires('domain-no-shell-packages', `${S}/orders/domain/bad-shell-by-name.ts`));
  });

  it('keeps the backend and the frontend shells apart by name', () => {
    assert.ok(fires('backends-no-next-shell', `${S}/bad-next-shell-by-name.ts`));
    assert.ok(fires('frontends-no-nest-shell', 'apps/malfe/app/bad-nest-shell-by-name.ts'));
  });

  it('rejects the toolkit in the domain by name', () => {
    assert.ok(fires('qry-7-domain-no-toolkit', `${S}/orders/domain/bad-toolkit-core.ts`));
  });

  it('rejects the zod entry outside an adapter by name', () => {
    assert.ok(
      fires(
        'qry-7-zod-entry-only-in-adapters',
        `${S}/orders/application/bad-toolkit-zod.service.ts`,
      ),
    );
  });

  it('rejects the drizzle entry outside infrastructure by name', () => {
    assert.ok(fires('qry-7-domain-no-toolkit', `${S}/orders/domain/bad-toolkit-drizzle.ts`));
    assert.ok(
      fires(
        'qry-7-drizzle-entry-only-in-infrastructure',
        `${S}/orders/application/bad-toolkit-drizzle.service.ts`,
      ),
    );
  });

  it('lets infrastructure import the drizzle entry by name', () => {
    assert.ok(
      !cruise.violations.some(
        (v) =>
          v.from === `${S}/orders/infrastructure/find-orders.filter-binding.ts` &&
          v.rule.name.startsWith('qry-'),
      ),
    );
  });

  it('lets a spec import the core entry by name and rejects its zod entry', () => {
    assert.ok(!fires('qry-filter-spec-is-leaf', `${S}/orders/queries/find/find.filter-spec.ts`));
    assert.ok(
      fires('qry-filter-spec-is-leaf', `${S}/orders/queries/find/bad-toolkit-zod.filter-spec.ts`),
    );
  });

  it('lets the request DTO import the zod entry by name under the DTO rule', () => {
    assert.ok(
      !fires(
        'contracts-dto-imports-only-contract-files',
        `${S}/orders/queries/find/find.request.dto.ts`,
      ),
    );
  });

  it('lets the request DTO import the zod entry by name', () => {
    assert.ok(
      !cruise.violations.some(
        (v) =>
          v.from === `${S}/orders/queries/find/find.request.dto.ts` &&
          v.rule.name.startsWith('qry-'),
      ),
    );
  });
});
