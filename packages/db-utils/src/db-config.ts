export const SSL_MODES = [
  'disable',
  'allow',
  'prefer',
  'require',
  'verify-ca',
  'verify-full',
] as const;

export type SslMode = (typeof SSL_MODES)[number];

/** What a login needs to reach a database. The admin login of the bootstrap has no schema (ADR-094 item 7). */
export interface DbConnectionConfig {
  host: string;
  port: number;
  name: string;
  sslMode: SslMode;
  user: string;
  password: string;
  /** Path of the CA certificate file; set only when the server certificate is checked against it. */
  sslCaFile?: string;
}

export interface DbConfig extends DbConnectionConfig {
  schema: string;
}

/** A second set of the same fields under another prefix, without a schema: `DB_ADMIN_HOST`, `DB_ADMIN_PORT`, ... */
export interface PrefixedDbOptions {
  /** The variable prefix without the trailing underscore, for example `DB_ADMIN`. */
  prefix: string;
  schema: false;
}

/** Names of the variables that are missing or invalid; never their values (they may be secrets). */
export class DbConfigError extends Error {
  readonly missing: readonly string[];
  readonly invalid: readonly string[];

  constructor(missing: readonly string[], invalid: readonly string[]) {
    const parts: string[] = [];
    if (missing.length > 0) parts.push(`missing: ${missing.join(', ')}`);
    if (invalid.length > 0) parts.push(`invalid: ${invalid.join(', ')}`);
    super(`database configuration is incomplete (${parts.join('; ')})`);
    this.name = 'DbConfigError';
    this.missing = missing;
    this.invalid = invalid;
  }
}

export type Env = Readonly<Record<string, string | undefined>>;

// The schema goes into `-c search_path=<schema>`: a plain identifier keeps a space, a comma or a quote from
// turning that option into a second setting or a different search path.
const SCHEMA = /^[A-Za-z_][A-Za-z0-9_]*$/;
const PORT = /^\d{1,5}$/;
const HOST = /^[^\s/?#@]+$/;

const isSslMode = (value: string): value is SslMode =>
  (SSL_MODES as readonly string[]).includes(value);

const PREFIX = /^[A-Z][A-Z0-9]*(_[A-Z][A-Z0-9]*)*$/;

/**
 * Reads the connection settings from environment variables (ADR-061). Reports every missing or invalid name
 * in one error so a broken deployment is fixed in one round, and never prints a value.
 *
 * With `{ prefix: 'DB_ADMIN', schema: false }` it reads the same fields under another prefix and without a schema
 * (`DB_ADMIN_HOST`, `DB_ADMIN_PORT`, `DB_ADMIN_NAME`, `DB_ADMIN_SSL_MODE`, `DB_ADMIN_USER`, `DB_ADMIN_PASSWORD`, and
 * the optional `DB_ADMIN_SSL_CA_FILE`): the login of the bootstrap, ADR-094 item 7. There is still no connection URL
 * in the environment.
 */
export function readDbConfig(env: Env): DbConfig;
export function readDbConfig(env: Env, options: PrefixedDbOptions): DbConnectionConfig;
export function readDbConfig(env: Env, options?: PrefixedDbOptions): DbConfig | DbConnectionConfig {
  const prefix = options?.prefix ?? 'DB';
  if (!PREFIX.test(prefix)) throw new Error(`invalid variable prefix "${prefix}"`);
  const withSchema = options === undefined;
  const missing: string[] = [];
  const invalid: string[] = [];
  const read = (suffix: string): string | undefined => {
    const name = `${prefix}_${suffix}`;
    const value = env[name];
    if (value === undefined || value === '') {
      missing.push(name);
      return undefined;
    }
    return value;
  };

  const host = read('HOST');
  const portText = read('PORT');
  const name = read('NAME');
  const schema = withSchema ? read('SCHEMA') : undefined;
  const sslText = read('SSL_MODE');
  const user = read('USER');
  const password = read('PASSWORD');
  const caName = `${prefix}_SSL_CA_FILE`;
  const caFile = env[caName] === '' ? undefined : env[caName];

  if (host !== undefined && !HOST.test(host)) invalid.push(`${prefix}_HOST`);
  let port = 0;
  if (portText !== undefined) {
    port = PORT.test(portText) ? Number(portText) : 0;
    if (port < 1 || port > 65535) invalid.push(`${prefix}_PORT`);
  }
  if (schema !== undefined && !SCHEMA.test(schema)) invalid.push(`${prefix}_SCHEMA`);
  if (sslText !== undefined && !isSslMode(sslText)) invalid.push(`${prefix}_SSL_MODE`);

  if (missing.length > 0 || invalid.length > 0) throw new DbConfigError(missing, invalid);

  const connection: DbConnectionConfig = {
    host: host!,
    port,
    name: name!,
    sslMode: sslText as SslMode,
    user: user!,
    password: password!,
    ...(caFile === undefined ? {} : { sslCaFile: caFile }),
  };
  return withSchema ? { ...connection, schema: schema! } : connection;
}
