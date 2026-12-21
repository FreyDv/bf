// Architecture boundaries (ENF-1, ADR-013). Layers are told apart by folder and by file suffix
// (STR-6, STR-7). Loosening a rule needs an ADR naming its ID; fix the import instead.

import {
  BACKEND_DTO_FILES,
  DTO_IMPORT_TARGETS,
  FILTER_SPEC_IMPORT_TARGETS,
  GENERATED_FILE_IMPORTS,
} from './scripts/lib/backend-contract-files.ts';

// The roots whose modules these layer rules read (ADR-008): the backends malbe and cpbe, whose modules are the folders
// of src/, and the Nest shell packages logging and health (ADR-008 item 7), whose one module is their src/ - so a
// controller, an infrastructure file or a slice inside them keeps the rules it had in a backend. Non-capturing, so
// `$1` in a rule below is the module.
const SRC = '^(?:apps/(?:malbe|cpbe)/src|packages/(?:logging|health))';
const MODULE = `${SRC}/([^/]+)`;

const ADAPTER =
  '\\.(router|procedure|controller|resolver|cli-controller|message-controller|request\\.dto)\\.ts$';
const APPLICATION_IN_SLICE =
  '\\.(command|query|command-handler|query-handler|service|port|domain-event-handler)\\.ts$';

// ADR-015 item 15: a test file is exempt from DEP-2 and, for vitest only, from DEP-3. DEP-5, DEP-8
// and DEP-9 still hold for it, which keeps the exemption inside its own module.
const TEST = '\\.(e2e\\.)?test\\.ts$';
// A Nest guard or exception filter shared by the slices of a module, and the module's one tRPC router (QRY-9), sit at
// the module root (STR-4): they are interface adapters too, so they obey the adapter rules and the application does not
// import them.
const MODULE_ADAPTER = `${SRC}/[^/]+/[^/]+\\.(guard|filter|router)\\.ts$`;

const DOMAIN = `${MODULE}/domain/`;
// ADR-013: a domain folder of any app, not only the backend modules the layer rules above read.
const DOMAIN_ANY = ['^apps/[^/]+/src/domain/', '^apps/[^/]+/src/.*/domain/'];
const APPLICATION = `${MODULE}/application/`;
const INFRASTRUCTURE = `${MODULE}/infrastructure/`;
const DTOS = `${MODULE}/dtos/`;
const SLICE = `${MODULE}/(commands|queries)/`;

// QRY-6, QRY-7 (ADR-014): the filter toolkit is one package with the entries core, zod and drizzle. The
// patterns read the package name as well as the path it resolves to, so a rule holds before the package is
// installed or built (the way the openai rule below does).
const TOOLKIT = '^@bf/query-filter(/|$)|^packages/query-filter/';
const TOOLKIT_ZOD = '^@bf/query-filter/zod(/|$)|^packages/query-filter/dist/zod/';
const TOOLKIT_DRIZZLE = '^@bf/query-filter/drizzle(/|$)|^packages/query-filter/dist/drizzle/';
const TOOLKIT_SRC = '^packages/query-filter/src/';
// ADR-018: the connection settings and URL builder read process configuration and build a connection string, so
// they belong to infrastructure and the composition root. The pattern reads the package name as well as the path.
const DB_UTILS = '^@bf/db-utils(/|$)|^packages/db-utils/';
// ADR-015: the test database helper reaches a real Postgres, so only a test file may import it (and the package
// itself). It is a devDependency of its consumers and never part of an image. The pattern reads the name as well.
const TEST_DB = '^@bf/test-db(/|$)|^packages/test-db/';
const TOOLKIT_CORE = '^@bf/query-filter/core(/|$)|^packages/query-filter/dist/core/';
const ZOD = '(^|/)node_modules/zod/|^zod(/|$)';
// ADR-014: the suffixes .filter-spec, .filter-binding, .filter-compiler and the folder public/ are defined in
// query-filter-rules.md (QRY rules, Layout of one query) and enforced here.
const PUBLIC = `${MODULE}/public/`;
const FILTER_SPEC = `${SRC}/.*\\.filter-spec\\.ts$`;
const FILTER_BINDING = `${SRC}/.*\\.filter-binding\\.ts$`;
// ADR-014 item 6, QRY-12: the compiler of a module's filter, which another module's infrastructure imports. The code
// lives in the module's infrastructure/ (QRY-7); the file in public/ only re-exports it (ADR-014).
const FILTER_COMPILER = `${SRC}/[^/]+/public/.*\\.filter-compiler\\.ts$`;
const FILTER_COMPILER_FILE = '\\.filter-compiler\\.ts$';
// What public/ may import (ADR-014): other public/ files, the toolkit core entry, specs and enum files.
const PUBLIC_IMPORTS = [PUBLIC, TOOLKIT_CORE, FILTER_SPEC_IMPORT_TARGETS.source];

// ADR-008 item 7: the app shell of the backends, one package per topic. A backend imports each through its package entry
// only. The patterns read the package name as well as the path, so a rule holds before the package is built.
const SHELL = '(?:nest-bootstrap|logging|health|database|command-bus|migrate)';
const SHELL_PACKAGE = `^packages/${SHELL}/`;
const SHELL_NAME = `^@bf/${SHELL}(/|$)`;
const SHELL_ENTRY = `^packages/${SHELL}/dist/index\\.(js|d\\.ts)$`;
// ADR-008 item 8: the shell of the frontends, one package per topic, imported by name like the backend shell. It and
// the backend shell stay apart: a Next.js package has no use for NestJS, and a backend renders no page.
const NEXT_SHELL = '(?:next-csp|next-health|next-config)';
const NEXT_SHELL_PACKAGE = `^packages/${NEXT_SHELL}/`;
const NEXT_SHELL_NAME = `^@bf/${NEXT_SHELL}(/|$)`;
const NEXT_SHELL_ENTRY = `^packages/${NEXT_SHELL}/dist/index\\.(js|d\\.ts)$`;
const BACKEND = '^apps/(?:malbe|cpbe)/';
const FRONTEND = '^apps/(?:malfe|cpfe)/';
// ADR-016: the pino adapter and the wiring of the logging module, now the package @bf/logging.
const LOGGING_INFRASTRUCTURE = '^packages/logging/src/(infrastructure/|logging\\.module\\.ts$)';

const NPM = [
  'npm',
  'npm-dev',
  'npm-optional',
  'npm-peer',
  'npm-bundled',
  'npm-no-pkg',
  'npm-unknown',
];

/** @type {import('dependency-cruiser').IConfiguration} */
export default {
  forbidden: [
    {
      name: 'dep-2-domain-is-innermost',
      comment: 'DEP-2: the domain imports only the domain and the shared kernel.',
      severity: 'error',
      from: { path: DOMAIN, pathNot: TEST },
      to: {
        path: [APPLICATION, INFRASTRUCTURE, DTOS, `${SLICE}.*(${ADAPTER}|${APPLICATION_IN_SLICE})`],
      },
    },
    {
      name: 'dep-3-domain-no-libraries',
      comment:
        'DEP-3, DEP-6: no framework, ORM, driver, HTTP, logger, SDK or validation library in the domain. A single-purpose library needs an ADR.',
      severity: 'error',
      from: { path: DOMAIN, pathNot: TEST },
      to: { dependencyTypes: NPM },
    },
    {
      name: 'dep-3-domain-tests-only-vitest',
      comment:
        'DEP-3, ADR-015 item 15: a test file in the domain may import vitest and no other library.',
      severity: 'error',
      from: { path: `${DOMAIN}.*${TEST}` },
      to: { dependencyTypes: NPM, pathNot: '(^|/)node_modules/vitest/' },
    },
    {
      name: 'dep-3-domain-no-io',
      comment: 'DEP-3: no process-external access from the domain.',
      severity: 'error',
      from: { path: DOMAIN },
      to: {
        dependencyTypes: ['core'],
        path: '^(node:)?(fs|fs/promises|net|http|http2|https|tls|dgram|dns|child_process|cluster|worker_threads)$',
      },
    },
    {
      name: 'dep-2-application-no-outer-layers',
      comment: 'DEP-2: application code does not reach infrastructure or interface adapters.',
      severity: 'error',
      from: { path: [APPLICATION, `${SLICE}.*${APPLICATION_IN_SLICE}`], pathNot: TEST },
      to: { path: [INFRASTRUCTURE, DTOS, `${SLICE}.*${ADAPTER}`, MODULE_ADAPTER] },
    },
    {
      name: 'dep-2-infrastructure-only-ports',
      comment:
        'DEP-2: infrastructure implements application ports and never imports other application code or adapters.',
      severity: 'error',
      from: { path: INFRASTRUCTURE, pathNot: TEST },
      to: {
        path: [
          `${APPLICATION}(?!ports/)`,
          DTOS,
          `${SLICE}.*(${ADAPTER}|\\.(command|query|command-handler|query-handler|service|domain-event-handler)\\.ts$)`,
        ],
      },
    },
    {
      name: 'dep-2-adapters-no-domain-no-infrastructure',
      comment:
        'DEP-2, ADP-3: interface adapters talk to the application through commands, queries and the bus only.',
      severity: 'error',
      from: { path: [`${SLICE}.*${ADAPTER}`, DTOS, MODULE_ADAPTER], pathNot: TEST },
      to: { path: [DOMAIN, INFRASTRUCTURE] },
    },
    {
      name: 'tests-are-leaves',
      comment:
        'ADR-015 item 15: no file that is not a test imports one, so the test exemption cannot be reached from production code.',
      severity: 'error',
      from: { pathNot: TEST },
      to: { path: TEST },
    },
    {
      name: 'dep-4-openai-only-in-infrastructure',
      comment:
        'DEP-4, ADR-032 items 2-5, 7: the openai SDK is imported only by an adapter in infrastructure/; application code reaches the provider through a port. The pattern also matches the bare name, so the rule holds before the package is installed.',
      severity: 'error',
      from: { pathNot: INFRASTRUCTURE },
      to: { path: '(^|/)node_modules/openai/|^openai(/|$)' },
    },
    {
      name: 'dep-4-jose-only-in-infrastructure',
      comment:
        'DEP-4, ADR-031: jose (the Auth0 access token check) is imported only by an adapter in infrastructure/; application code reaches it through a port. The pattern also matches the bare name, so the rule holds before the package is installed.',
      severity: 'error',
      from: { pathNot: INFRASTRUCTURE },
      to: { path: '(^|/)node_modules/jose/|^jose(/|$)' },
    },
    {
      name: 'dep-4-aws4fetch-only-in-infrastructure',
      comment:
        'DEP-4, ADR-033 item 11: aws4fetch (SigV4 signing for object storage) is imported only by an adapter in infrastructure/; application code reaches storage through a port. The pattern also matches the bare name, so the rule holds before the package is installed.',
      severity: 'error',
      from: { pathNot: INFRASTRUCTURE },
      to: { path: '(^|/)node_modules/aws4fetch/|^aws4fetch(/|$)' },
    },
    {
      name: 'dep-4-qr-only-in-infrastructure',
      comment:
        'DEP-4, ADR-034 item 3: the qr package is imported only by an adapter in infrastructure/; the spot module sees the rendering port (APP-12). The pattern also matches the bare name and the decode.js entry, so the rule holds before the package is installed.',
      severity: 'error',
      from: { pathNot: INFRASTRUCTURE },
      to: { path: '(^|/)node_modules/qr/|^qr(/|$)' },
    },
    {
      name: 'dep-4-pino-only-in-infrastructure-and-module-wiring',
      comment:
        'DEP-4, DEP-3, ADR-016 items 1, 15, 16, 21: pino, nestjs-pino and pino-http are imported only by an adapter in infrastructure/ and by the wiring file of a module (<module>/<module>.module.ts), in a backend or in the package @bf/logging (ADR-008 item 7); application code writes through the Logger port of @bf/kernel. The pattern also matches the bare name, so the rule holds before the package is installed.',
      severity: 'error',
      from: {
        pathNot: [INFRASTRUCTURE, `${SRC}/[^/]+/[^/]+\\.module\\.ts$`, LOGGING_INFRASTRUCTURE],
      },
      to: {
        path: '(^|/)node_modules/(pino|nestjs-pino|pino-http)/|^(pino|nestjs-pino|pino-http)(/|$)',
      },
    },
    {
      name: 'dep-5-modules-only-through-public',
      comment: 'DEP-5, QRY-12: another module is reachable only through its public/ folder.',
      severity: 'error',
      from: { path: `${MODULE}/` },
      to: { path: `${SRC}/[^/]+/(?!public/)`, pathNot: `${SRC}/$1/` },
    },
    {
      name: 'dep-8-no-slice-to-slice',
      comment:
        'DEP-8: a use case does not import another use case; shared logic moves to module level.',
      severity: 'error',
      from: { path: `${MODULE}/(?:commands|queries)/([^/]+)/` },
      to: {
        path: `${SRC}/$1/(?:commands|queries)/`,
        pathNot: `${SRC}/$1/(?:commands|queries)/$2/`,
      },
    },
    {
      name: 'dep-9-no-circular',
      comment: 'DEP-9: cycles are forbidden at every level.',
      severity: 'error',
      from: {},
      to: { circular: true },
    },
    {
      name: 'apps-do-not-import-each-other',
      comment: 'ADR-008: apps share code only through packages.',
      severity: 'error',
      from: { path: '^apps/([^/]+)/' },
      to: { path: '^apps/', pathNot: '^apps/$1/' },
    },
    {
      name: 'contracts-only-dtos-from-backend',
      comment:
        'ADR-012: the generated router file reads from backend only request and response DTOs and enums, so the frontend never type-checks domain or infrastructure code.',
      severity: 'error',
      from: { path: '^packages/contracts/' },
      // The suffixes have one home, scripts/lib/backend-contract-files.ts (ADR-012).
      to: { path: '^apps/', pathNot: GENERATED_FILE_IMPORTS.source },
    },
    {
      name: 'contracts-router-from-its-own-backend',
      comment:
        'ADR-012: packages/contracts/src/generated/<backend>/ is the router type of that backend only, so one product never compiles the DTOs of the other.',
      severity: 'error',
      from: { path: '^packages/contracts/src/generated/([^/]+)/' },
      to: { path: '^apps/', pathNot: '^apps/$1/' },
    },
    {
      name: 'malfe-reads-only-malbe-contracts',
      comment:
        'ADR-012: a frontend imports the contracts of its own backend: malfe those of malbe.',
      severity: 'error',
      from: { path: '^apps/malfe/' },
      to: { path: '^packages/contracts/src/(generated/)?cpbe' },
    },
    {
      name: 'cpfe-reads-only-cpbe-contracts',
      comment: 'ADR-012: a frontend imports the contracts of its own backend: cpfe those of cpbe.',
      severity: 'error',
      from: { path: '^apps/cpfe/' },
      to: { path: '^packages/contracts/src/(generated/)?malbe' },
    },
    {
      name: 'domain-packages-only-kernel',
      comment:
        'DEP-3, ENF-4, ADR-013: from a domain folder only packages/kernel/ is importable out of packages/. dep-3 sees npm types only, so a workspace package (the contracts of QRY-20, the filter toolkit of QRY-6) passes it.',
      severity: 'error',
      from: { path: DOMAIN_ANY },
      to: { path: '^packages/', pathNot: '^packages/kernel/' },
    },
    {
      name: 'kernel-is-domain-free',
      comment:
        'ENF-4, ADR-013: the shared kernel holds no domain concept and depends on no other workspace package, so it imports nothing from an application or from another package. The domain may import the kernel, which is why the kernel cannot reach back.',
      severity: 'error',
      from: { path: '^packages/kernel/' },
      to: { path: ['^apps/', '^packages/(?!kernel/)'] },
    },
    {
      name: 'kernel-npm-only-neverthrow',
      comment:
        'ENF-4, DEP-6, ADR-013: the kernel imports from npm only neverthrow (ADR-013 item 10). A new library in the kernel needs an ADR.',
      severity: 'error',
      from: { path: '^packages/kernel/', pathNot: TEST },
      to: { dependencyTypes: NPM, pathNot: '(^|/)node_modules/neverthrow/' },
    },
    {
      name: 'kernel-tests-only-neverthrow-and-vitest',
      comment: 'ENF-4, ADR-013: a test file in the kernel may import vitest on top of neverthrow.',
      severity: 'error',
      from: { path: `^packages/kernel/.*${TEST}` },
      to: { dependencyTypes: NPM, pathNot: '(^|/)node_modules/(neverthrow|vitest)/' },
    },
    {
      name: 'db-utils-not-in-domain-or-application',
      comment:
        'DEP-3, DEP-4, ADR-018: @bf/db-utils (DB_* settings, connection URL) is imported neither by the domain nor by the application layer, tests included. Infrastructure and the composition root read the configuration and hand the application a port.',
      severity: 'error',
      from: { path: [...DOMAIN_ANY, DOMAIN, APPLICATION, `${SLICE}.*${APPLICATION_IN_SLICE}`] },
      to: { path: DB_UTILS },
    },
    {
      name: 'test-db-only-from-tests',
      comment:
        'ENF-1, TST-3, ADR-015: @bf/test-db (the guarded connection to mal_test or cp_test) is imported by test files and by its own package only, so no production file, fixture module or config reaches a database through it. A fixture that needs a schema name builds the name itself.',
      severity: 'error',
      from: { pathNot: [TEST, '^packages/test-db/'] },
      to: { path: TEST_DB },
    },
    {
      name: 'qry-7-domain-no-toolkit',
      comment:
        'QRY-7, ADR-014: the domain imports nothing from the filter toolkit. domain-packages-only-kernel catches the resolved path; this one catches the package name, so it also holds when the toolkit is not built.',
      severity: 'error',
      from: { path: DOMAIN_ANY },
      to: { path: TOOLKIT },
    },
    {
      name: 'qry-7-zod-entry-only-in-adapters',
      comment:
        'QRY-7, ADR-014: the zod entry (toZod) is imported by interface adapters only, the router and the request DTO. A filter spec, a query, a handler and an adapter of infrastructure read the core entry, which holds no Zod.',
      severity: 'error',
      from: { pathNot: [ADAPTER, TEST, TOOLKIT_SRC] },
      to: { path: TOOLKIT_ZOD },
    },
    {
      name: 'qry-6-core-no-libraries',
      comment:
        'QRY-6, ADR-014: the core entry of the toolkit is plain data and types, with no Zod and no Drizzle, so the application layer can read it.',
      severity: 'error',
      from: { path: `${TOOLKIT_SRC}core/`, pathNot: TEST },
      to: { dependencyTypes: NPM },
    },
    {
      name: 'qry-6-core-tests-only-vitest',
      comment:
        'QRY-6, ADR-014: a test file of the core entry may import vitest on top of the entry itself.',
      severity: 'error',
      from: { path: `${TOOLKIT_SRC}core/.*${TEST}` },
      to: { dependencyTypes: NPM, pathNot: '(^|/)node_modules/vitest/' },
    },
    {
      name: 'qry-6-zod-entry-only-zod',
      comment: 'QRY-6, ADR-014: the zod entry imports from npm only zod.',
      severity: 'error',
      from: { path: `${TOOLKIT_SRC}zod/`, pathNot: TEST },
      to: { dependencyTypes: NPM, pathNot: '(^|/)node_modules/zod/' },
    },
    {
      name: 'qry-6-zod-tests-only-zod-and-vitest',
      comment: 'QRY-6, ADR-014: a test file of the zod entry may import vitest on top of zod.',
      severity: 'error',
      from: { path: `${TOOLKIT_SRC}zod/.*${TEST}` },
      to: { dependencyTypes: NPM, pathNot: '(^|/)node_modules/(zod|vitest)/' },
    },
    {
      name: 'qry-7-drizzle-entry-only-in-infrastructure',
      comment:
        'QRY-7, ADR-014: the drizzle entry (compile) is imported by infrastructure only, where the read adapter holds the Drizzle query. A filter compiler a module publishes in public/ for other modules (ADR-014 item 6) is not exempt here: its code lives in infrastructure/ and the file in public/ only re-exports it (ADR-014).',
      severity: 'error',
      from: {
        pathNot: [INFRASTRUCTURE, TEST, TOOLKIT_SRC, '^packages/query-filter/test/'],
      },
      to: { path: TOOLKIT_DRIZZLE },
    },
    {
      name: 'qry-12-filter-compiler-only-from-infrastructure',
      comment:
        'QRY-12, ADR-014: another module reaches a filter compiler, which public/ holds, from its infrastructure only. The spec of a module (.filter-spec) is the part every layer but the domain may read; the compiler is not.',
      severity: 'error',
      from: { pathNot: [INFRASTRUCTURE, TEST] },
      to: { path: FILTER_COMPILER },
    },
    {
      name: 'dep-2-domain-no-filter-spec',
      comment:
        'DEP-2, QRY-7, ADR-014: a filter spec is neutral for application, adapters and infrastructure, and the domain imports none: a spec is built on the toolkit core entry, which the domain may not read.',
      severity: 'error',
      from: { path: DOMAIN },
      to: { path: FILTER_SPEC },
    },
    {
      name: 'dep-2-domain-no-public',
      comment:
        "DEP-2, DEP-5, ADR-014: the domain does not import a public/ folder, its own or another module's; public/ is what a module gives to others, outside the domain.",
      severity: 'error',
      from: { path: DOMAIN },
      to: { path: PUBLIC },
    },
    {
      name: 'qry-filter-spec-is-leaf',
      comment:
        "QRY-1, QRY-7, ADR-014: a .filter-spec imports only the toolkit core entry, other .filter-spec files (its module, or another module's public/) and enum files that are not in domain/ (QRY-20), so the spec stays plain data every layer but the domain may read.",
      severity: 'error',
      from: { path: FILTER_SPEC },
      to: { pathNot: [TOOLKIT_CORE, FILTER_SPEC_IMPORT_TARGETS.source] },
    },
    {
      name: 'qry-filter-binding-only-in-infrastructure',
      comment:
        "QRY-7, QRY-15, ADR-014: a .filter-binding maps fields to columns, which is Drizzle, so the file lives in infrastructure/. The check reads the file's imports: a binding always imports the drizzle entry and its spec.",
      severity: 'error',
      from: { path: FILTER_BINDING, pathNot: INFRASTRUCTURE },
      to: {},
    },
    {
      name: 'qry-public-only-contract-files',
      comment:
        "DEP-5, QRY-12, ADR-014: public/ imports only other public/ files, the toolkit core entry, .filter-spec and enum files. The domain, the application layer and the module's infrastructure are not imported from there; the one exception is a filter compiler re-export, the next rule.",
      severity: 'error',
      from: { path: PUBLIC, pathNot: [TEST, FILTER_COMPILER_FILE] },
      to: { pathNot: PUBLIC_IMPORTS },
    },
    {
      name: 'qry-public-compiler-reexports-own-infrastructure',
      comment:
        "QRY-7, QRY-12, ADR-014: a .filter-compiler in public/ may import, on top of what public/ may import, the .filter-compiler files of its own module's infrastructure/ (the code lives there and the file in public/ re-exports it). That it re-exports and does no more is not machine-checked.",
      severity: 'error',
      from: { path: `${PUBLIC}.*${FILTER_COMPILER_FILE}`, pathNot: TEST },
      to: {
        pathNot: [...PUBLIC_IMPORTS, `${SRC}/$1/infrastructure/.*${FILTER_COMPILER_FILE}`],
      },
    },
    {
      name: 'contracts-dto-imports-only-contract-files',
      comment:
        'ADR-012, ADR-014: what a request DTO, a response DTO or an enum file imports decides the type the frontend sees, and the generated router file reads them. They import other contract files outside domain/, the toolkit core and zod entries, zod and the enum files of packages/contracts; never the @bf/contracts index, which imports the generated file.',
      severity: 'error',
      from: { path: BACKEND_DTO_FILES.source },
      to: { pathNot: [DTO_IMPORT_TARGETS.source, TOOLKIT_CORE, TOOLKIT_ZOD, ZOD] },
    },
    {
      name: 'qry-6-drizzle-entry-only-drizzle-orm',
      comment: 'QRY-6, ADR-014: the drizzle entry imports from npm only drizzle-orm.',
      severity: 'error',
      from: { path: `${TOOLKIT_SRC}drizzle/`, pathNot: TEST },
      to: { dependencyTypes: NPM, pathNot: '(^|/)node_modules/drizzle-orm/' },
    },
    {
      name: 'qry-6-drizzle-tests-only-drizzle-orm-pg-and-vitest',
      comment:
        'QRY-6, ADR-014: a test file of the drizzle entry may import vitest and the pg driver on top of drizzle-orm.',
      severity: 'error',
      from: { path: `${TOOLKIT_SRC}drizzle/.*${TEST}` },
      to: {
        dependencyTypes: NPM,
        pathNot: '(^|/)node_modules/(drizzle-orm|vitest|pg|@types/pg)/',
      },
    },
    {
      name: 'qry-6-entries-are-independent',
      comment:
        'QRY-6, ADR-014: the entries of the toolkit depend on core and on nothing else of the package, so what a layer imports from one entry does not drag in another.',
      severity: 'error',
      from: { path: `${TOOLKIT_SRC}(core|zod|drizzle)/` },
      to: {
        path: `${TOOLKIT_SRC}(core|zod|drizzle)/`,
        pathNot: [`${TOOLKIT_SRC}$1/`, `${TOOLKIT_SRC}core/`],
      },
    },
    {
      name: 'qry-6-toolkit-no-apps',
      comment:
        'QRY-6, ADR-008: the toolkit is a package, so it imports nothing from an application.',
      severity: 'error',
      from: { path: '^packages/query-filter/' },
      to: { path: '^apps/' },
    },
    {
      name: 'shell-packages-no-apps',
      comment:
        'ADR-008 item 7: the shell packages (@bf/nest-bootstrap, @bf/logging, @bf/health, @bf/migrate) serve every backend, so they import nothing from an application.',
      severity: 'error',
      from: { path: SHELL_PACKAGE },
      to: { path: '^apps/' },
    },
    {
      name: 'shell-packages-only-through-entry-points',
      comment:
        'ADR-008 item 7: an application or another package imports a shell package by its name, which resolves to the entry of its exports; its src/ and its other built files are internal. A package imports its own files freely.',
      severity: 'error',
      from: { path: '^((?:apps|packages)/[^/]+)/' },
      to: { path: SHELL_PACKAGE, pathNot: [SHELL_ENTRY, '^$1/'] },
    },
    {
      name: 'migrate-plain-node',
      comment:
        'ADR-019, ADR-008 item 7: @bf/migrate is what the migration Job runs before the application starts, with plain Node: no NestJS, nothing of the other shell packages. The pattern also matches the bare name.',
      severity: 'error',
      from: { path: '^packages/migrate/' },
      to: {
        path: [
          '(^|/)node_modules/(@nestjs/|nestjs-[^/]+/|reflect-metadata/)',
          '^(@nestjs/|nestjs-|reflect-metadata$)',
          '^packages/(?:nest-bootstrap|logging|health|database|command-bus)/',
          '^@bf/(?:nest-bootstrap|logging|health|database|command-bus)(/|$)',
        ],
      },
    },
    {
      name: 'domain-no-shell-packages',
      comment:
        'DEP-3, ENF-4, ADR-008 item 7: the domain imports no shell package; domain-packages-only-kernel catches the resolved path, this one also the package name, so it holds when the package is not built.',
      severity: 'error',
      from: { path: DOMAIN_ANY },
      to: { path: [SHELL_NAME, SHELL_PACKAGE] },
    },
    {
      name: 'next-shell-packages-no-apps',
      comment:
        'ADR-008 item 8: the frontend shell packages (@bf/next-csp, @bf/next-health, @bf/next-config) serve every frontend, so they import nothing from an application.',
      severity: 'error',
      from: { path: NEXT_SHELL_PACKAGE },
      to: { path: '^apps/' },
    },
    {
      name: 'next-shell-packages-only-through-entry-points',
      comment:
        'ADR-008 item 8: an application or another package imports a frontend shell package by its name, which resolves to the entry of its exports; its src/ and its other built files are internal. A package imports its own files freely.',
      severity: 'error',
      from: { path: '^((?:apps|packages)/[^/]+)/' },
      to: { path: NEXT_SHELL_PACKAGE, pathNot: [NEXT_SHELL_ENTRY, '^$1/'] },
    },
    {
      name: 'next-shell-no-nest',
      comment:
        'ADR-008 items 7, 8: a frontend shell package imports no NestJS and no backend shell package; it runs inside Next.js. The pattern also matches the bare name.',
      severity: 'error',
      from: { path: NEXT_SHELL_PACKAGE },
      to: {
        path: [
          '(^|/)node_modules/(@nestjs/|nestjs-[^/]+/)',
          '^(@nestjs/|nestjs-)',
          SHELL_PACKAGE,
          SHELL_NAME,
        ],
      },
    },
    {
      name: 'frontends-no-nest-shell',
      comment:
        'ADR-008 items 7, 8: a frontend imports no backend shell package; its own shell is the frontend shell packages. The pattern also matches the bare name.',
      severity: 'error',
      from: { path: FRONTEND },
      to: { path: [SHELL_PACKAGE, SHELL_NAME] },
    },
    {
      name: 'backends-no-next-shell',
      comment:
        'ADR-008 items 7, 8: a backend and a backend shell package import no frontend shell package. The pattern also matches the bare name.',
      severity: 'error',
      from: { path: [BACKEND, SHELL_PACKAGE] },
      to: { path: [NEXT_SHELL_PACKAGE, NEXT_SHELL_NAME] },
    },
    {
      name: 'not-to-unresolvable',
      comment: 'An import the checker cannot resolve is an import it cannot check.',
      severity: 'error',
      from: {},
      to: { couldNotResolve: true },
    },
    {
      name: 'not-to-dev-dep-from-prod',
      comment:
        'Production code does not import devDependencies: an image installs none (ADR-025). The source of the shell packages is production code of every backend or frontend, and so is the proxy of a frontend.',
      severity: 'error',
      from: {
        path: [
          '^apps/[^/]+/(src|app)/',
          '^apps/[^/]+/proxy\\.ts$',
          `^packages/${SHELL}/src/`,
          `^packages/${NEXT_SHELL}/src/`,
        ],
        pathNot: '\\.test\\.tsx?$',
      },
      to: { dependencyTypes: ['npm-dev'] },
    },
  ],
  options: {
    // A package that exports from dist/ stays in the graph as a leaf (ADR-013): the import is seen
    // and the rules judge it, while the build output behind it is not read.
    doNotFollow: { path: ['node_modules', '^packages/[^/]+/dist/'] },
    exclude: { path: ['^apps/[^/]+/dist/', '(^|/)\\.next/', '(^|/)coverage/'] },
    tsPreCompilationDeps: true,
    // The backends' tsconfig files are the same file in each app; one of them resolves the whole graph.
    tsConfig: { fileName: 'apps/malbe/tsconfig.json' },
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default', 'types'],
    },
    reporterOptions: { text: { highlightFocused: true } },
  },
};
