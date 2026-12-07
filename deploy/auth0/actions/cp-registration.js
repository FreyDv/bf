// Auth0 Action, trigger post-user-registration, Node 22 (specs/customer-access, Actions). Tells cpbe the account exists
// so the pending customer becomes active. Nothing it gets back changes Auth0: when this call fails, the first login
// completes the customer. Secrets of the Action: CPBE_URL, CPBE_AUTH0_HOOK_SECRET, CPFE_LOCAL_CLIENT_ID.
const TIMEOUT_MS = 2000;

exports.onExecutePostUserRegistration = async (event) => {
  if (
    event.client?.client_id !== undefined &&
    event.client.client_id === event.secrets.CPFE_LOCAL_CLIENT_ID
  ) {
    return;
  }
  try {
    await fetch(`${event.secrets.CPBE_URL}/api/auth0/registration`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${event.secrets.CPBE_AUTH0_HOOK_SECRET}`,
      },
      body: JSON.stringify({
        eventId: crypto.randomUUID(),
        auth0UserId: event.user.user_id,
        email: event.user.email,
        connection: event.connection.name,
        occurredAt: new Date().toISOString(),
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    // Decided by post-login.
  }
};
