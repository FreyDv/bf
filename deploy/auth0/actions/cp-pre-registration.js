// Auth0 Action, trigger pre-user-registration, Node 22 (specs/customer-access, Actions). Asks cpbe whether the email may
// register before Auth0 creates the account; anything but 204 within 2 s refuses the sign-up. Secrets of the Action:
// CPBE_URL, CPBE_AUTH0_HOOK_SECRET, CPFE_LOCAL_CLIENT_ID. This file is the source; the tenant gets it through the Auth0 MCP.
const TIMEOUT_MS = 2000;
const UNAVAILABLE = 'Регистрация сейчас недоступна, попробуйте позже.';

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

exports.onExecutePreUserRegistration = async (event, api) => {
  // cpfe-local registers without cpbe: no pending customer, the first production login checks the email.
  if (
    event.client?.client_id !== undefined &&
    event.client.client_id === event.secrets.CPFE_LOCAL_CLIENT_ID
  ) {
    return;
  }
  const { status, message } = await callCpbe(event, 'pre-registration', {
    eventId: crypto.randomUUID(),
    email: event.user.email,
    connection: event.connection.name,
    ip: event.request?.ip ?? null,
    userAgent: event.request?.user_agent ?? null,
  });
  if (status === 204) return;
  api.validation.error(
    'invalid_payload',
    status === 422 && message !== null ? message : UNAVAILABLE,
  );
};
