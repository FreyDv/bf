// The ports of the customer module, injected by token (DEP-4): the module wires the Drizzle adapters to them.
export const CUSTOMER_REPOSITORY = Symbol('CUSTOMER_REPOSITORY');
export const EMAIL_BLOCKLIST = Symbol('EMAIL_BLOCKLIST');
export const ACCESS_LOG = Symbol('ACCESS_LOG');
/** The shared secret of the Auth0 webhooks (`CPBE_AUTH0_HOOK_SECRET`); the module refuses to start without it. */
export const AUTH0_HOOK_SECRET = Symbol('AUTH0_HOOK_SECRET');
