import type { Logger as PinoLogger } from 'pino';
import type { Options } from 'pino-http';

// A request is logged by what is safe to keep: no headers (cookie, authorization), no remote address, no query string,
// where a tRPC call carries its input (ADR-016 items 5, 13, ERR-6). Each serializer is an allowlist.
export function pathOf(url: string | undefined): string {
  return (url ?? '').split(/[?#]/, 1)[0] ?? '';
}

// The health probe of the platform asks every few seconds; a record each would bury the real ones (ADR-026). Exactly
// this path: other noise is filtered in production by OBS-2. The path is spelled out here because API_PREFIX lives in
// @bf/nest-bootstrap, which depends on this package, and the route in @bf/health.
const PROBE_PATH = '/api/health';

type Req = { method?: string; url?: string };
type Res = { statusCode?: number };

export function httpLoggingOptions(logger: PinoLogger): Options {
  return {
    logger,
    autoLogging: { ignore: (req) => pathOf(req.url) === PROBE_PATH },
    serializers: {
      req: (req: Req) => ({ method: req.method, path: pathOf(req.url) }),
      res: (res: Res) => ({ statusCode: res.statusCode }),
    },
  };
}
