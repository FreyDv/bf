// The three Auth0 Actions of specs/customer-access against a fake fetch and fake event and api objects
// (`pnpm auth0:actions:test`). Each file is run as Auth0 runs it - CommonJS, `exports.onExecute...` - with fetch
// injected, so nothing leaves the process.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

type Fetch = (url: string, init: RequestInit) => Promise<Response>;
type Handler = (event: unknown, api?: unknown) => Promise<void>;

const SECRETS = {
  CPBE_URL: 'https://cp.example.test',
  CPBE_AUTH0_HOOK_SECRET: 'hook-secret',
  CPFE_LOCAL_CLIENT_ID: 'local-client',
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function load(file: string, fetch: Fetch): Record<string, Handler> {
  const source = readFileSync(new URL(file, import.meta.url), 'utf8');
  const module = { exports: {} as Record<string, Handler> };
  new Function('exports', 'module', 'fetch', source)(module.exports, module, fetch);
  return module.exports;
}

interface Call {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
  signal: AbortSignal | null | undefined;
}

/** A fetch that records each call and answers with `answer`. */
function fakeFetch(answer: () => Promise<Response>) {
  const calls: Call[] = [];
  const fetch: Fetch = (url, init) => {
    calls.push({
      url,
      headers: init.headers as Record<string, string>,
      body: JSON.parse(init.body as string) as Record<string, unknown>,
      signal: init.signal,
    });
    return answer();
  };
  return { calls, fetch };
}

const status = (code: number, body?: unknown) => () =>
  Promise.resolve(new Response(body === undefined ? null : JSON.stringify(body), { status: code }));
const refused = status(422, {
  errorCode: 'CUSTOMER.EMAIL_TAKEN',
  message: 'Этот email уже зарегистрирован.',
});
const unreachable = () => Promise.reject(new TypeError('fetch failed'));

function fakeApi() {
  const record: string[][] = [];
  return {
    record,
    api: {
      validation: {
        error: (code: string, message: string) => record.push(['validation.error', code, message]),
      },
      access: { deny: (message: string) => record.push(['access.deny', message]) },
      accessToken: {
        setCustomClaim: (name: string, value: string) =>
          record.push(['setCustomClaim', name, value]),
      },
    },
  };
}

const event = (clientId?: string, protocol = 'oidc-basic-profile') => ({
  secrets: SECRETS,
  transaction: { protocol },
  ...(clientId === undefined ? {} : { client: { client_id: clientId } }),
  user: { user_id: 'auth0|1', email: 'a@x.io', email_verified: true },
  connection: { name: 'Username-Password-Authentication' },
  request: { ip: '203.0.113.7', user_agent: 'Mozilla/5.0' },
});

describe('cp-pre-registration', () => {
  const run = async (
    answer: () => Promise<Response>,
    clientId: string | undefined = 'prod-client',
  ) => {
    const { calls, fetch } = fakeFetch(answer);
    const { record, api } = fakeApi();
    await load('./cp-pre-registration.js', fetch)['onExecutePreUserRegistration']!(
      event(clientId),
      api,
    );
    return { calls, record };
  };

  it('sends the email to /api/auth0/pre-registration with the secret, a fresh eventId and a 2 s limit', async () => {
    const { calls, record } = await run(status(204));

    assert.equal(calls.length, 1);
    assert.equal(calls[0]!.url, 'https://cp.example.test/api/auth0/pre-registration');
    assert.equal(calls[0]!.headers['authorization'], 'Bearer hook-secret');
    assert.match(calls[0]!.body['eventId'] as string, UUID);
    assert.deepEqual(
      { ...calls[0]!.body, eventId: 'x' },
      {
        eventId: 'x',
        email: 'a@x.io',
        connection: 'Username-Password-Authentication',
        ip: '203.0.113.7',
        userAgent: 'Mozilla/5.0',
      },
    );
    assert.ok(calls[0]!.signal instanceof AbortSignal);
    assert.deepEqual(record, []);
  });

  it('refuses with the message of a 422', async () => {
    const { record } = await run(refused);
    assert.deepEqual(record, [
      ['validation.error', 'invalid_payload', 'Этот email уже зарегистрирован.'],
    ]);
  });

  for (const [name, answer] of [
    ['401', status(401, { errorCode: 'UNAUTHORIZED' })],
    ['400', status(400, { errorCode: 'VALIDATION', errors: [] })],
    ['500', status(500, { errorCode: 'INTERNAL' })],
    ['no answer', unreachable],
    ['a timeout', () => Promise.reject(new DOMException('timed out', 'TimeoutError'))],
  ] as const) {
    it(`refuses as unavailable on ${name}`, async () => {
      const { record } = await run(answer);
      assert.deepEqual(record, [
        ['validation.error', 'invalid_payload', 'Регистрация сейчас недоступна, попробуйте позже.'],
      ]);
    });
  }

  it('lets cpfe-local through without calling cpbe; without event.client it calls', async () => {
    const local = await run(unreachable, 'local-client');
    assert.equal(local.calls.length, 0);
    assert.deepEqual(local.record, []);

    const noClient = await run(status(204), undefined);
    assert.equal(noClient.calls.length, 1);
  });
});

describe('cp-registration', () => {
  const run = async (
    answer: () => Promise<Response>,
    clientId: string | undefined = 'prod-client',
  ) => {
    const { calls, fetch } = fakeFetch(answer);
    await load('./cp-registration.js', fetch)['onExecutePostUserRegistration']!(event(clientId));
    return calls;
  };

  it('sends the account to /api/auth0/registration', async () => {
    const calls = await run(status(204));

    assert.equal(calls[0]!.url, 'https://cp.example.test/api/auth0/registration');
    assert.equal(calls[0]!.headers['authorization'], 'Bearer hook-secret');
    assert.match(calls[0]!.body['eventId'] as string, UUID);
    assert.ok(!Number.isNaN(Date.parse(calls[0]!.body['occurredAt'] as string)));
    assert.deepEqual(
      { ...calls[0]!.body, eventId: 'x', occurredAt: 'y' },
      {
        eventId: 'x',
        auth0UserId: 'auth0|1',
        email: 'a@x.io',
        connection: 'Username-Password-Authentication',
        occurredAt: 'y',
      },
    );
  });

  it('does nothing visible on a refusal or a failure: post-login decides', async () => {
    await run(refused);
    await run(status(500));
    await run(unreachable);
  });

  it('skips cpbe for cpfe-local', async () => {
    assert.equal((await run(status(204), 'local-client')).length, 0);
  });
});

describe('cp-login', () => {
  const run = async (
    answer: () => Promise<Response>,
    clientId: string | undefined = 'prod-client',
  ) => {
    const { calls, fetch } = fakeFetch(answer);
    const { record, api } = fakeApi();
    await load('./cp-login.js', fetch)['onExecutePostLogin']!(event(clientId), api);
    return { calls, record };
  };

  it('records the login in cpbe and puts the email claim into the access token on 204', async () => {
    const { calls, record } = await run(status(204));

    assert.equal(calls[0]!.url, 'https://cp.example.test/api/auth0/login');
    assert.equal(calls[0]!.headers['authorization'], 'Bearer hook-secret');
    assert.deepEqual(
      { ...calls[0]!.body, eventId: 'x', occurredAt: 'y' },
      {
        eventId: 'x',
        auth0UserId: 'auth0|1',
        email: 'a@x.io',
        emailVerified: true,
        connection: 'Username-Password-Authentication',
        ip: '203.0.113.7',
        userAgent: 'Mozilla/5.0',
        occurredAt: 'y',
      },
    );
    assert.deepEqual(record, [['setCustomClaim', 'https://cp.malinina.ca/email', 'a@x.io']]);
  });

  it('denies the login with the message of a 422, without the claim', async () => {
    const { record } = await run(refused);
    assert.deepEqual(record, [['access.deny', 'Этот email уже зарегистрирован.']]);
  });

  for (const [name, answer] of [
    ['401', status(401)],
    ['400', status(400)],
    ['503', status(503)],
    ['no answer', unreachable],
  ] as const) {
    it(`denies the login as unavailable on ${name}`, async () => {
      const { record } = await run(answer);
      assert.deepEqual(record, [['access.deny', 'Вход сейчас недоступен, попробуйте позже.']]);
    });
  }

  it('on a token refresh only puts the email claim, without calling cpbe', async () => {
    const { calls, fetch } = fakeFetch(unreachable);
    const { record, api } = fakeApi();

    await load('./cp-login.js', fetch)['onExecutePostLogin']!(
      event('prod-client', 'oauth2-refresh-token'),
      api,
    );

    assert.equal(calls.length, 0);
    assert.deepEqual(record, [['setCustomClaim', 'https://cp.malinina.ca/email', 'a@x.io']]);
  });

  it('lets cpfe-local in without cpbe, with the email claim', async () => {
    const { calls, record } = await run(unreachable, 'local-client');

    assert.equal(calls.length, 0);
    assert.deepEqual(record, [['setCustomClaim', 'https://cp.malinina.ca/email', 'a@x.io']]);
  });
});

/** A cpbe that never answers: only the Action's own signal can end the wait, as a real fetch would. */
const hanging: Fetch = (_url, init) =>
  new Promise((_, reject) =>
    init.signal?.addEventListener('abort', () => reject(init.signal?.reason as Error)),
  );

/** Runs an Action against the hanging cpbe and returns how long it waited. */
async function timed(file: string, handler: string, api?: unknown): Promise<number> {
  const started = Date.now();
  await load(file, hanging)[handler]!(event('prod-client'), api);
  return Date.now() - started;
}

const assertTwoSeconds = (waited: number) =>
  assert.ok(waited >= 1900 && waited < 3000, `waited ${waited} ms`);

describe('the 2 s limit', () => {
  it('cp-pre-registration refuses as unavailable after 2 s without an answer', async () => {
    const { record, api } = fakeApi();
    assertTwoSeconds(await timed('./cp-pre-registration.js', 'onExecutePreUserRegistration', api));
    assert.deepEqual(record, [
      ['validation.error', 'invalid_payload', 'Регистрация сейчас недоступна, попробуйте позже.'],
    ]);
  });

  it('cp-registration gives up after 2 s without an answer and changes nothing', async () => {
    assertTwoSeconds(await timed('./cp-registration.js', 'onExecutePostUserRegistration'));
  });

  it('cp-login denies the login after 2 s without an answer', async () => {
    const { record, api } = fakeApi();
    assertTwoSeconds(await timed('./cp-login.js', 'onExecutePostLogin', api));
    assert.deepEqual(record, [['access.deny', 'Вход сейчас недоступен, попробуйте позже.']]);
  });
});
