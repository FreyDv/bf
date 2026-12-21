import type { RouterInputs, RouterOutputs } from '@bf/contracts/cpbe';
import { auth0 } from './auth0';

// Calls to cpbe from the server of cpfe (ADR-031 item 31): the access token of the session goes as a bearer, so the
// browser never sees it. CPBE_URL is the backend inside the cluster (deploy/apps/cpfe/values.yaml); every answer is
// read fresh (no-store), a card must never come from a cache.
function cpbeUrl(): string {
  const url = process.env['CPBE_URL']?.trim();
  if (url === undefined || url === '')
    throw new Error('CPBE_URL is not set: cpfe cannot reach cpbe');
  return url.replace(/\/$/, '');
}

type Procedure = keyof RouterInputs['spot'];

/** A tRPC query of `spot` for the signed-in customer; a refusal or an outage throws (the page shows its error). */
export async function spotQuery<P extends Procedure>(
  procedure: P,
  input: RouterInputs['spot'][P],
): Promise<RouterOutputs['spot'][P]> {
  const { token } = await auth0.getAccessToken();
  const response = await fetch(
    `${cpbeUrl()}/api/trpc/spot.${procedure}?input=${encodeURIComponent(JSON.stringify(input))}`,
    { headers: { authorization: `Bearer ${token}` }, cache: 'no-store' },
  );
  const body = (await response.json()) as {
    result?: { data: RouterOutputs['spot'][P] };
    error?: { data?: { code?: string } };
  };
  if (body.result === undefined) {
    throw new Error(`cpbe spot.${procedure}: ${body.error?.data?.code ?? response.status}`);
  }
  return body.result.data;
}
