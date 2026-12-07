// Auth0 Action, trigger post-login, Node 22 (specs/customer-access, Actions). Records an interactive login in cpbe, which also
// completes a customer whose registration call never arrived; only a 204 within 2 s lets the login through, and then
// the access token carries the email. Secrets of the Action: CPBE_URL, CPBE_AUTH0_HOOK_SECRET, CPFE_LOCAL_CLIENT_ID.
const TIMEOUT_MS = 2000;
const UNAVAILABLE = 'Вход сейчас недоступен, попробуйте позже.';
const EMAIL_CLAIM = 'https://cp.malinina.ca/email';

/** POSTs to a cpbe webhook; `status` 0 means no answer in time or no connection. */
async function callCpbe(event, path, body) {
  try {
    const response = await fetch(`${event.secrets.CPBE_URL}/api/auth0/${path}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${event.secrets.CPBE_AUTH0_HOOK_SECRET}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    let message = null;
    if (response.status === 422) {
      const parsed = await response.json().catch(() => null);
      message = typeof parsed?.message === 'string' ? parsed.message : null;
    }
    return { status: response.status, message };
  } catch {
    return { status: 0, message: null };
  }
}

exports.onExecutePostLogin = async (event, api) => {
  const local =
    event.client?.client_id !== undefined &&
    event.client.client_id === event.secrets.CPFE_LOCAL_CLIENT_ID;
  // A refresh of the token is not a login: only the claim, no record (owner 2026-12-07; an inactive customer's tokens
  // are CPAUTH-1's).
  const refresh = event.transaction?.protocol === 'oauth2-refresh-token';
  if (!local && !refresh) {
    const { status, message } = await callCpbe(event, 'login', {
      eventId: crypto.randomUUID(),
      auth0UserId: event.user.user_id,
      email: event.user.email,
      emailVerified: event.user.email_verified === true,
      connection: event.connection.name,
      ip: event.request?.ip ?? null,
      userAgent: event.request?.user_agent ?? null,
      occurredAt: new Date().toISOString(),
    });
    if (status !== 204) {
      api.access.deny(status === 422 && message !== null ? message : UNAVAILABLE);
      return;
    }
  }
  api.accessToken.setCustomClaim(EMAIL_CLAIM, event.user.email);
};
