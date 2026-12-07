import 'reflect-metadata';
import { randomBytes, randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { configureApp } from '@bf/nest-bootstrap';
import { openSharedTestDatabase, type TestDatabase } from '@bf/test-db';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../app.module.js';

// The acceptance criteria of specs/customer-access through the three webhooks, on cp_test with the real migrations
// (TST-1..3, ADR-015 items 18, 19). The criteria about the Auth0 side (cpbe unreachable, the refusal text, the email
// claim, cpfe-local) are proved by the tests of deploy/auth0/actions. Every address and Auth0 id of this run carries
// RUN, so the cleanup removes only what this file made.
const RUN = randomBytes(4).toString('hex');
const SECRET = process.env['CPBE_AUTH0_HOOK_SECRET'] ?? '';
const D = `x${RUN}.io`;
const sub = (id: string) => `${id}-${RUN}`;
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

let app: INestApplication;
let origin: string;
let db: TestDatabase;

const post = (path: string, body: unknown, authorization: string | null = `Bearer ${SECRET}`) =>
  fetch(`${origin}/api/auth0/${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(authorization === null ? {} : { authorization }),
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

const preRegistration = (email: string) =>
  post('pre-registration', {
    eventId: randomUUID(),
    email,
    connection: 'Username-Password-Authentication',
    ip: '203.0.113.7',
    userAgent: 'Mozilla/5.0',
  });

const registration = (auth0UserId: string, email: string, eventId = randomUUID()) =>
  post('registration', {
    eventId,
    auth0UserId,
    email,
    connection: 'Username-Password-Authentication',
    occurredAt: new Date().toISOString(),
  });

const login = (
  auth0UserId: string,
  email: string,
  options: {
    eventId?: string;
    emailVerified?: boolean;
    connection?: string;
    userAgent?: string;
  } = {},
) =>
  post('login', {
    eventId: options.eventId ?? randomUUID(),
    auth0UserId,
    email,
    emailVerified: options.emailVerified ?? true,
    connection: options.connection ?? 'google-oauth2',
    ip: '203.0.113.7',
    userAgent: options.userAgent ?? 'Mozilla/5.0',
    occurredAt: new Date().toISOString(),
  });

interface CustomerRow {
  id: string;
  email: string;
  status: string;
  auth0_user_id: string | null;
  email_verified: boolean;
  created_at: Date;
}

const customers = async () =>
  (
    await db.pool.query<CustomerRow>(
      `select id, email, status, auth0_user_id, email_verified, created_at from customer
       where email like $1 order by email`,
      [`%${RUN}%`],
    )
  ).rows;

const customer = async (email: string) => (await customers()).find((row) => row.email === email);

const events = async () =>
  (
    await db.pool.query<{
      event_id: string;
      kind: string;
      user_agent: string | null;
      ip: string | null;
    }>(
      `select e.event_id, e.kind, e.user_agent, host(e.ip) as ip from customer_access_event e
       join customer c on c.id = e.customer_id where c.email like $1 order by e.received_at, e.kind desc`,
      [`%${RUN}%`],
    )
  ).rows;

const outbox = async () =>
  (
    await db.pool.query<{ subject: string; payload: Record<string, unknown> }>(
      `select subject, payload from deo where aggregate_id in (select id from customer where email like $1) order by seq`,
      [`%${RUN}%`],
    )
  ).rows;

const block = (kind: 'address' | 'domain', value: string) =>
  db.pool.query('insert into email_blocklist (value, kind) values ($1, $2)', [value, kind]);

const active = async (auth0UserId: string, email: string) => {
  expect((await registration(auth0UserId, email)).status).toBe(204);
};

/** An active customer whose email Auth0 has verified: a login with `emailVerified: true`. */
const verified = async (auth0UserId: string, email: string) => {
  await active(auth0UserId, email);
  expect((await login(auth0UserId, email, { emailVerified: true })).status).toBe(204);
};

const outboxOf = async (aggregateId: string) =>
  (
    await db.pool.query<{ subject: string; payload: Record<string, unknown> }>(
      'select subject, payload from deo where aggregate_id = $1 order by seq',
      [aggregateId],
    )
  ).rows;

beforeAll(async () => {
  db = await openSharedTestDatabase();
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = moduleRef.createNestApplication();
  configureApp(app);
  await app.listen(0, '127.0.0.1');
  origin = await app.getUrl();
});

afterEach(async () => {
  const like = `%${RUN}%`;
  await db.pool.query(
    `delete from deo where aggregate_type = 'CUSTOMER'
       and aggregate_id in (select id from customer where email like $1)`,
    [like],
  );
  await db.pool.query(
    `delete from customer_access_event where customer_id in (select id from customer where email like $1)`,
    [like],
  );
  await db.pool.query('delete from customer where email like $1', [like]);
  await db.pool.query('delete from email_blocklist where value like $1', [like]);
});

afterAll(async () => {
  await app?.close();
  await db?.close();
});

describe('registration', () => {
  it('by password: pre-registration makes a pending customer, registration makes it active with one event', async () => {
    expect((await preRegistration(`a@${D}`)).status).toBe(204);
    expect(await customer(`a@${D}`)).toMatchObject({ status: 'pending', auth0_user_id: null });

    expect((await registration(sub('auth0|1'), `a@${D}`)).status).toBe(204);
    expect(await customer(`a@${D}`)).toMatchObject({
      status: 'active',
      auth0_user_id: sub('auth0|1'),
    });
    expect((await events()).map((e) => e.kind)).toEqual(['registration']);
    expect((await outbox()).map((e) => e.subject)).toEqual([
      'CUSTOMER.CREATED.STATE',
      'CUSTOMER.UPDATED.STATE',
      'CUSTOMER.UPDATED.ACTIVATED',
    ]);
  });

  it('sign up gives one registration and one login', async () => {
    await preRegistration(`a@${D}`);
    await registration(sub('auth0|1'), `a@${D}`);
    expect((await login(sub('auth0|1'), `a@${D}`)).status).toBe(204);

    expect((await events()).map((e) => e.kind).sort()).toEqual(['login', 'registration']);
  });

  it.each(['a@', '@b.c', 'a@b'])(
    'refuses %j with 422 CUSTOMER.EMAIL_INVALID, the text the Action shows, and writes nothing',
    async (email) => {
      const response = await preRegistration(email);

      expect(response.status).toBe(422);
      expect(await response.json()).toEqual({
        errorCode: 'CUSTOMER.EMAIL_INVALID',
        message: 'Некорректный email.',
      });
      expect(await customers()).toEqual([]);
    },
  );

  it('refuses an email with whitespace inside as a malformed request', async () => {
    const response = await preRegistration(`a b@${D}`);

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      errorCode: 'VALIDATION',
      errors: [{ path: 'email' }],
    });
  });

  it.each([`иван${RUN}@mail.ru`, `user@пример${RUN}.рф`, `a@xn--${RUN}.xn--p1ai`])(
    'accepts %j: Auth0 checks the format, Unicode and punycode pass',
    async (email) => {
      expect((await preRegistration(email)).status).toBe(204);
      expect(await customer(email)).toMatchObject({ status: 'pending' });
    },
  );

  it('refuses an email an active customer holds, whatever its case and spaces', async () => {
    await active(sub('auth0|1'), `a@${D}`);

    const response = await preRegistration(` A@${D.toUpperCase()} `);

    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({
      errorCode: 'CUSTOMER.EMAIL_TAKEN',
      message: 'Этот email уже зарегистрирован.',
    });
    expect(await customers()).toHaveLength(1);
  });

  it('refuses a blocked domain but not its subdomain', async () => {
    await block('domain', `spam${RUN}.io`);

    const blocked = await preRegistration(`b@spam${RUN}.io`);
    expect(blocked.status).toBe(422);
    expect(await blocked.json()).toEqual({
      errorCode: 'CUSTOMER.EMAIL_BLOCKED',
      message: 'Регистрация с этим email недоступна.',
    });
    expect((await preRegistration(`b@sub.spam${RUN}.io`)).status).toBe(204);
  });

  it('refuses a blocked address', async () => {
    await block('address', `c@${D}`);

    expect((await preRegistration(`c@${D}`)).status).toBe(422);
    expect(await customers()).toEqual([]);
  });

  it('starts a repeated pre-registration over: one row, a newer created_at', async () => {
    await preRegistration(`a@${D}`);
    const first = (await customer(`a@${D}`))!.created_at;
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect((await preRegistration(`a@${D}`)).status).toBe(204);

    const rows = await customers();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.created_at.getTime()).toBeGreaterThan(first.getTime());
  });

  it('keeps one pending row when the same email pre-registers twice at once', async () => {
    const responses = await Promise.all([preRegistration(`a@${D}`), preRegistration(`a@${D}`)]);

    expect(responses.map((r) => r.status)).toEqual([204, 204]);
    expect(await customers()).toHaveLength(1);
  });
});

describe('login', () => {
  it('completes a pending customer whose registration never arrived', async () => {
    await preRegistration(`a@${D}`);

    expect((await login(sub('auth0|1'), `a@${D}`)).status).toBe(204);

    expect(await customer(`a@${D}`)).toMatchObject({
      status: 'active',
      auth0_user_id: sub('auth0|1'),
    });
    expect((await events()).map((e) => e.kind).sort()).toEqual(['login', 'registration']);
  });

  it('creates a new social customer active at once', async () => {
    expect((await login(sub('google-oauth2|7'), `g@${D}`)).status).toBe(204);

    expect(await customer(`g@${D}`)).toMatchObject({ status: 'active' });
    expect((await events()).map((e) => e.kind).sort()).toEqual(['login', 'registration']);
    expect((await outbox()).map((e) => e.subject)).toEqual([
      'CUSTOMER.CREATED.STATE',
      'CUSTOMER.CREATED.ACTIVATED',
      'CUSTOMER.CREATED.LOGGED_IN',
    ]);
  });

  it('refuses a new social customer on a blocked domain and writes nothing', async () => {
    await block('domain', D);

    const response = await login(sub('google-oauth2|7'), `g@${D}`);

    expect(response.status).toBe(422);
    expect(((await response.json()) as { errorCode: string }).errorCode).toBe(
      'CUSTOMER.EMAIL_BLOCKED',
    );
    expect(await customers()).toEqual([]);
  });

  it('refuses a second account on an email a verified active customer holds', async () => {
    await verified(sub('auth0|1'), `a@${D}`);

    const response = await login(sub('google-oauth2|7'), `a@${D}`);

    expect(response.status).toBe(422);
    expect(((await response.json()) as { errorCode: string }).errorCode).toBe(
      'CUSTOMER.EMAIL_TAKEN',
    );
  });

  it('logs a repeated login once more, takes email_verified, and keeps IP and User-Agent out of the outbox', async () => {
    await active(sub('auth0|1'), `a@${D}`);

    expect((await login(sub('auth0|1'), `a@${D}`, { emailVerified: true })).status).toBe(204);

    expect((await customer(`a@${D}`))?.email_verified).toBe(true);
    expect((await events()).filter((e) => e.kind === 'login')).toMatchObject([
      { ip: '203.0.113.7', user_agent: 'Mozilla/5.0' },
    ]);
    expect(JSON.stringify(await outbox())).not.toMatch(/203\.0\.113\.7|Mozilla/);
    expect((await outbox()).at(-1)?.subject).toBe('CUSTOMER.UPDATED.LOGGED_IN');
  });

  it('lets a verified email displace an unverified holder: the holder goes with its record', async () => {
    await active(sub('auth0|1'), `a@${D}`);
    const displaced = (await customer(`a@${D}`))!.id;

    try {
      expect((await login(sub('google-oauth2|7'), `a@${D}`, { emailVerified: true })).status).toBe(
        204,
      );

      expect(await customer(`a@${D}`)).toMatchObject({
        auth0_user_id: sub('google-oauth2|7'),
        email_verified: true,
      });
      const left = await db.pool.query(
        'select 1 from customer_access_event where customer_id = $1',
        [displaced],
      );
      expect(left.rowCount).toBe(0);
      const events = await outboxOf(displaced);
      expect(events.slice(-2).map((e) => e.subject)).toEqual([
        'CUSTOMER.DELETED.STATE',
        'CUSTOMER.DELETED.DISPLACED',
      ]);
      expect(events.at(-1)?.payload).toMatchObject({ byAuth0UserId: sub('google-oauth2|7') });

      const again = await login(sub('auth0|1'), `a@${D}`, { emailVerified: false });
      expect(again.status).toBe(422);
      expect(((await again.json()) as { errorCode: string }).errorCode).toBe(
        'CUSTOMER.EMAIL_TAKEN',
      );
    } finally {
      await db.pool.query('delete from deo where aggregate_id = $1', [displaced]);
    }
  });

  it('refuses as taken when the login does not bring the email verified', async () => {
    await active(sub('auth0|1'), `a@${D}`);

    const response = await login(sub('google-oauth2|7'), `a@${D}`, { emailVerified: false });

    expect(response.status).toBe(422);
    expect(await customer(`a@${D}`)).toMatchObject({ auth0_user_id: sub('auth0|1') });
  });

  it('takes over a new email from Auth0', async () => {
    await active(sub('auth0|1'), `a@${D}`);

    expect((await login(sub('auth0|1'), `n@${D}`)).status).toBe(204);

    expect((await customers()).map((row) => row.email)).toEqual([`n@${D}`]);
  });

  it('cuts a User-Agent longer than 512 characters instead of refusing it', async () => {
    await active(sub('auth0|1'), `a@${D}`);

    expect((await login(sub('auth0|1'), `a@${D}`, { userAgent: 'u'.repeat(600) })).status).toBe(
      204,
    );

    expect((await events()).find((e) => e.kind === 'login')?.user_agent).toHaveLength(512);
  });

  it('first login in production of an account made through cpfe-local: checked, active, two events', async () => {
    expect((await login(sub('auth0|9'), `l@${D}`)).status).toBe(204);

    expect(await customer(`l@${D}`)).toMatchObject({
      status: 'active',
      auth0_user_id: sub('auth0|9'),
    });
    expect((await events()).map((e) => e.kind).sort()).toEqual(['login', 'registration']);
  });

  it('removes events older than 365 days and pending customers older than 24 hours', async () => {
    await active(sub('auth0|1'), `a@${D}`);
    const { id } = (await customer(`a@${D}`))!;
    const now = Date.now();
    const old = randomUUID();
    const recent = randomUUID();
    for (const [eventId, age] of [
      [old, 366 * DAY],
      [recent, 364 * DAY],
    ] as const) {
      await db.pool.query(
        `insert into customer_access_event
           (event_id, customer_id, kind, auth0_user_id, email, connection, occurred_at)
         values ($1, $2, 'login', $3, $4, 'google-oauth2', $5)`,
        [eventId, id, sub('auth0|1'), `a@${D}`, new Date(now - age)],
      );
    }
    for (const [email, age] of [
      [`p25@${D}`, 25 * HOUR],
      [`p23@${D}`, 23 * HOUR],
    ] as const) {
      await db.pool.query(
        `insert into customer (id, email, status, created_at, updated_at, version)
         values ($1, $2, 'pending', $3, $3, 1)`,
        [randomUUID(), email, new Date(now - age)],
      );
    }

    expect((await login(sub('auth0|1'), `a@${D}`)).status).toBe(204);

    const kept = (await events()).map((e) => e.event_id);
    expect(kept).not.toContain(old);
    expect(kept).toContain(recent);
    expect((await customers()).map((row) => row.email)).toEqual([`a@${D}`, `p23@${D}`]);
  });

  it('removes at most 100 abandoned registrations per login, the oldest first', async () => {
    await active(sub('auth0|1'), `a@${D}`);
    const now = Date.now();
    await db.pool.query(
      `insert into customer (id, email, status, created_at, updated_at, version)
       select gen_random_uuid(), 'p' || n || '@' || $1, 'pending', $2::timestamptz - n * interval '1 second', $2, 1
       from generate_series(1, 150) as n`,
      [D, new Date(now - 25 * HOUR)],
    );

    expect((await login(sub('auth0|1'), `a@${D}`)).status).toBe(204);
    const left = (await customers()).filter((row) => row.status === 'pending');
    expect(left).toHaveLength(50);
    expect(
      left
        .map((row) => Number(row.email.slice(1, row.email.indexOf('@'))))
        .sort((x, y) => x - y)[0],
    ).toBe(1);

    expect((await login(sub('auth0|1'), `a@${D}`)).status).toBe(204);
    expect((await customers()).filter((row) => row.status === 'pending')).toEqual([]);
  });

  it('answers 500 INTERNAL and changes nothing when the database fails mid-login', async () => {
    await active(sub('auth0|1'), `a@${D}`);
    const before = { customers: await customers(), events: await events(), outbox: await outbox() };
    const constraint = `fail_${RUN}`;
    await db.pool.query(
      `alter table customer_access_event add constraint ${constraint} check (connection <> 'fail') not valid`,
    );
    try {
      const response = await login(sub('auth0|1'), `n@${D}`, { connection: 'fail' });

      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({ errorCode: 'INTERNAL' });
    } finally {
      await db.pool.query(`alter table customer_access_event drop constraint ${constraint}`);
    }
    expect({
      customers: await customers(),
      events: await events(),
      outbox: await outbox(),
    }).toEqual(before);
  });
});

describe('every webhook', () => {
  it('changes nothing on a repeat of the same event', async () => {
    await preRegistration(`a@${D}`);
    const eventId = randomUUID();
    await registration(sub('auth0|1'), `a@${D}`, eventId);
    await login(sub('auth0|1'), `a@${D}`, { eventId: randomUUID() });
    const loginId = (await events()).find((e) => e.kind === 'login')!.event_id;
    const before = { customers: await customers(), events: await events(), outbox: await outbox() };

    expect((await registration(sub('auth0|1'), `a@${D}`, eventId)).status).toBe(204);
    expect((await login(sub('auth0|1'), `n@${D}`, { eventId: loginId })).status).toBe(204);

    expect({
      customers: await customers(),
      events: await events(),
      outbox: await outbox(),
    }).toEqual(before);
  });

  it.each(['pre-registration', 'registration', 'login'])(
    '%s answers 401 UNAUTHORIZED without the secret, before it reads the body',
    async (path) => {
      for (const authorization of [null, 'Bearer wrong', SECRET, `Basic ${SECRET}`]) {
        const response = await post(path, { unexpected: true }, authorization);
        expect(response.status).toBe(401);
        expect(await response.json()).toEqual({ errorCode: 'UNAUTHORIZED' });
      }
      expect(await customers()).toEqual([]);
    },
  );

  it('answers 400 VALIDATION with every problem of the body at once', async () => {
    const response = await post('pre-registration', {
      email: `a@${D}`,
      connection: 'Username-Password-Authentication',
      ip: null,
      userAgent: null,
      extra: 1,
    });

    expect(response.status).toBe(400);
    const body = (await response.json()) as { errorCode: string; errors: { path: string }[] };
    expect(body.errorCode).toBe('VALIDATION');
    expect(body.errors).toHaveLength(2);
    expect(await customers()).toEqual([]);
  });

  it('lets two customers swap emails at login at the same time without a deadlock', async () => {
    await verified(sub('auth0|1'), `a@${D}`);
    await verified(sub('auth0|2'), `b@${D}`);

    const responses = await Promise.all([
      login(sub('auth0|1'), `b@${D}`),
      login(sub('auth0|2'), `a@${D}`),
    ]);

    // Each address is still held by the other active customer whichever runs first, so both are refused as taken;
    // what matters is the order of the locks: no deadlock, no 500, nothing changed.
    expect(responses.map((r) => r.status)).toEqual([422, 422]);
    expect((await customers()).map((row) => [row.email, row.auth0_user_id])).toEqual([
      [`a@${D}`, sub('auth0|1')],
      [`b@${D}`, sub('auth0|2')],
    ]);
  });

  it.each(['registration', 'login'] as const)(
    'answers two concurrent %s calls with the same eventId as one: 204 twice, one event',
    async (kind) => {
      await preRegistration(`a@${D}`);
      const eventId = randomUUID();
      const call = () =>
        kind === 'registration'
          ? registration(sub('auth0|1'), `a@${D}`, eventId)
          : login(sub('auth0|1'), `a@${D}`, { eventId });

      const responses = await Promise.all([call(), call()]);

      expect(responses.map((r) => r.status)).toEqual([204, 204]);
      expect((await events()).filter((e) => e.event_id === eventId)).toHaveLength(1);
    },
  );

  // The JSON parser of the platform answers before any route code runs, in its own shape (spec, Interface contracts).
  it('answers 400 to a body that is not JSON and writes nothing', async () => {
    const response = await post('login', '{"eventId":');

    expect(response.status).toBe(400);
    expect(await customers()).toEqual([]);
  });
});
