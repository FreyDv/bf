// Names whose value never reaches the log (ADR-032 item 4, ADR-043 item 7.3, ERR-6).
export const REDACTED_FIELDS = [
  'phone',
  'address',
  'password',
  'secret',
  'token',
  'accessToken',
  'refreshToken',
  'authorization',
  'cookie',
  'x-amz-security-token',
] as const;

export const REDACT_CENSOR = '[redacted]';

// pino paths: the name at the top level and one level deep. Deeper nesting is not covered; a caller that logs a
// deeper object chooses its fields.
export const REDACT_PATHS: string[] = REDACTED_FIELDS.flatMap((name) =>
  /^[A-Za-z_$][\w$]*$/.test(name) ? [name, `*.${name}`] : [`["${name}"]`, `*["${name}"]`],
);

// A signed link of Spaces (ADR-042, S3 query signing) carries its credential in the query string; whoever holds the
// link holds the object until it expires. A link is logged as a string (a URL field, pino-http's req.url, a message),
// where a field name cannot reach it, so every written line is masked: the parameter stays, its value does not.
export const SIGNED_LINK_PARAMETERS = [
  'X-Amz-Signature',
  'X-Amz-Credential',
  'X-Amz-Security-Token',
] as const;

const SIGNED_LINK_VALUE = new RegExp(`((?:${SIGNED_LINK_PARAMETERS.join('|')})=)[^&#\\s"]*`, 'gi');

/** The line with the value of every signing parameter replaced by the censor. */
export function hideSignedLinks(line: string): string {
  return line.replace(SIGNED_LINK_VALUE, `$1${REDACT_CENSOR}`);
}
