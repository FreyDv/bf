import type { DbConnectionConfig } from './db-config.js';

const encode = encodeURIComponent;

// An IPv6 literal must be in brackets inside a URL.
const hostPart = (host: string): string =>
  host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;

// A role name goes into `-c role=<name>`: a plain identifier keeps a space or a quote from becoming a second setting.
const ROLE = /^[A-Za-z_][A-Za-z0-9_]*$/;

export interface ConnectionUrlOptions {
  /** The role every session of the connection acts as from its first statement (`-c role=<role>`, ADR-094 item 12). */
  role?: string;
}

/**
 * Builds a postgres connection URL from validated settings (ADR-061). User, password and every query value are
 * percent-encoded (a space is `%20`, which libpq and pg-connection-string both read; `+` they do not), so a
 * password with `@`, `/`, `:` or `#` stays one password. The schema, when there is one, is set as the session
 * search path through the `options` parameter, with the role of `options.role` in the same parameter, and the CA
 * file, when there is one, as `sslrootcert`.
 */
export function buildConnectionUrl(
  config: DbConnectionConfig & { schema?: string },
  options: ConnectionUrlOptions = {},
): string {
  if (options.role !== undefined && !ROLE.test(options.role)) {
    throw new Error('role must be a plain identifier');
  }
  const query = [`sslmode=${encode(config.sslMode)}`];
  if (config.sslCaFile !== undefined) query.push(`sslrootcert=${encode(config.sslCaFile)}`);
  const settings = [
    ...(config.schema === undefined ? [] : [`-c search_path=${config.schema}`]),
    ...(options.role === undefined ? [] : [`-c role=${options.role}`]),
  ];
  if (settings.length > 0) query.push(`options=${encode(settings.join(' '))}`);
  const auth = `${encode(config.user)}:${encode(config.password)}`;
  return `postgres://${auth}@${hostPart(config.host)}:${config.port}/${encode(config.name)}?${query.join('&')}`;
}
