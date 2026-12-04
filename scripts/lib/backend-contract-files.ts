// Which backend files are a frontend's types (ADR-012), in one place (R4): image-check.ts, the contract typecheck
// step (contracts-typecheck.ts) and .dependency-cruiser.mjs read it. The generated files
// packages/contracts/src/generated/<backend>/server.ts import the DTO files by relative path, and `turbo --affected`
// does not see them: a backend is not a dependency of its frontend in the Turborepo graph.
//
// Two products, each a backend with its own frontend: malfbe serves malfe (malinina.ca), cpbe serves cpfe
// (cp.malinina.ca). A frontend reads the contracts of its own backend only.
//
// The `inputs` of the typecheck and lint tasks in packages/contracts/turbo.json and apps/<frontend>/turbo.json, and of
// the frontend build (ADR-012), are static JSON and cannot import this module: contractTurboGlobs() is what they must
// list, and contracts-typecheck.test.ts fails when they do not.

/** Each backend and the frontend that imports its contracts. */
export const FRONTEND_OF: Readonly<Record<string, string>> = { malfbe: 'malfe', cpbe: 'cpfe' };
export const BACKENDS = Object.keys(FRONTEND_OF);

// What the generated file may import directly: the files of a procedure's input, output and client enums.
const DTO_SUFFIXES = ['request.dto', 'response.dto', 'enum'];

// What a DTO imports in turn and so decides the type the frontend sees: the filter spec of a list query (ADR-014).
const CONTRACT_SUFFIXES = [...DTO_SUFFIXES, 'filter-spec'];

const alternation = (suffixes: string[]) => suffixes.map((s) => s.replaceAll('.', '\\.')).join('|');
const SRC = `^apps/(${BACKENDS.join('|')})/src/`;

// For dependency-cruiser `pathNot`: the direct imports of the generated file (rule contracts-only-dtos-from-backend).
export const GENERATED_FILE_IMPORTS = new RegExp(`\\.(${alternation(DTO_SUFFIXES)})\\.ts$`);

// ADR-014: what a DTO file may import (rule contracts-dto-imports-only-contract-files). A DTO is read by the generated
// router file and so by the frontend type check: whatever it imports decides the type the frontend sees. Contract
// files outside domain/, and the enum files of packages/contracts (QRY-20); never the package entries, which import
// the generated files, which import the DTOs. The filter toolkit entries and zod are in the config: they are not
// backend files.
const NOT_IN_DOMAIN = '(?!domain/)(?!.*/domain/)';
const backendFiles = (suffixes: string[]) =>
  `${SRC}${NOT_IN_DOMAIN}.*\\.(${alternation(suffixes)})\\.ts$`;
const CONTRACTS_ENUM_FILES = '^packages/contracts/src/.*\\.enum\\.ts$';

// The files the rule above judges: the same suffixes as the generated file's direct imports, inside a backend. An
// enum in domain/ is a domain file, which the generated file never reads; DEP-2 and DEP-3 judge it (ADR-014).
export const BACKEND_DTO_FILES = new RegExp(backendFiles(DTO_SUFFIXES));

export const DTO_IMPORT_TARGETS = new RegExp(
  `${backendFiles(CONTRACT_SUFFIXES)}|${CONTRACTS_ENUM_FILES}`,
);

// ADR-014: what a .filter-spec may import beyond the toolkit core entry: other specs and enum files.
export const FILTER_SPEC_IMPORT_TARGETS = new RegExp(
  `${backendFiles(['filter-spec', 'enum'])}|${CONTRACTS_ENUM_FILES}`,
);

// A change to one of these can break the type check and the image of the backend's frontend.
export const BACKEND_CONTRACT_FILES = new RegExp(
  `${SRC}.*\\.(${alternation(CONTRACT_SUFFIXES)})\\.ts$`,
);

/** The frontends whose types a list of changed files reaches, in the order of BACKENDS. */
export const frontendsTouchedByContracts = (changed: string[]): string[] => {
  const backends = new Set(
    changed.flatMap((file) => {
      const match = BACKEND_CONTRACT_FILES.exec(file);
      return match?.[1] ? [match[1]] : [];
    }),
  );
  return BACKENDS.filter((backend) => backends.has(backend)).map(
    (backend) => FRONTEND_OF[backend] as string,
  );
};

/** The same suffixes as turbo `inputs` globs, so that a DTO edit changes the hash of the tasks that compile it. */
export const contractTurboGlobs = (backends: readonly string[] = BACKENDS): string[] =>
  backends.flatMap((backend) =>
    CONTRACT_SUFFIXES.map((suffix) => `$TURBO_ROOT$/apps/${backend}/src/**/*.${suffix}.ts`),
  );
