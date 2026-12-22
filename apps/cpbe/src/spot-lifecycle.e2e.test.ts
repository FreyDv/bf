import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { configureApp } from '@bf/nest-bootstrap';
import { openSharedTestDatabase, type TestDatabase } from '@bf/test-db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from './app.module.js';
import { InMemoryAccessTokenVerifier } from './customer/application/ports/access-token.in-memory.js';
import { InMemoryCustomerDirectory } from './customer/application/ports/customer-directory.in-memory.js';
import { ACCESS_TOKEN_VERIFIER, CUSTOMER_DIRECTORY } from './customer/customer.tokens.js';
import { InMemorySpotPhotos } from './spot/application/ports/spot-photos.in-memory.js';
import { SPOT_PHOTOS } from './spot/spot.tokens.js';

// The behaviour of specs/spot-lifecycle through `spot.*` of tRPC on cp_test with the real migrations (TST-1..3, ADR-015
// items 18, 19): what needs Postgres - the version guard under concurrency, the creation key, the constraints, the
// restore of rows, the scope of the search, the outbox. The full matrix and the refusals of each command are the
// use-case tests of each slice. Identity and the photo bucket are doubles: who a token is belongs to the customer
// module (its own tests), the bucket to the photos adapter. Every plate here belongs to customers of this run only.
const ADMIN = randomUUID();
const OWNER = randomUUID();
const STRANGER = randomUUID();
const TOKEN = { admin: `t-${ADMIN}`, owner: `t-${OWNER}`, stranger: `t-${STRANGER}` } as const;
type Who = keyof typeof TOKEN | 'guest';

const PLACE_A = { latitude: 49.2827, longitude: -123.1207, address: 'Вход A' };
const PLACE_B = { latitude: 49.29, longitude: -123.13, address: null };

let app: INestApplication;
let origin: string;
let db: TestDatabase;
const photos = new InMemorySpotPhotos();
const previousAdmin = process.env['SPOT_ADMIN_CUSTOMER_ID'];

type Answer<T> = { ok: true; data: T } | { ok: false; code: string };

async function call<T = { version: number }>(
  who: Who,
  procedure: string,
  input: unknown,
  kind: 'query' | 'mutation' = 'mutation',
): Promise<Answer<T>> {
  const headers: Record<string, string> =
    who === 'guest' ? {} : { authorization: `Bearer ${TOKEN[who]}` };
  const url = `${origin}/api/trpc/spot.${procedure}`;
  const response =
    kind === 'query'
      ? await fetch(`${url}?input=${encodeURIComponent(JSON.stringify(input))}`, { headers })
      : await fetch(url, {
          method: 'POST',
          headers: { ...headers, 'content-type': 'application/json' },
          body: JSON.stringify(input),
        });
  const body = (await response.json()) as {
    result?: { data: T };
    error?: { data?: { code?: string } };
  };
  return body.result === undefined
    ? { ok: false, code: body.error?.data?.code ?? `HTTP ${response.status}` }
    : { ok: true, data: body.result.data };
}

const query = <T>(who: Who, procedure: string, input: unknown) =>
  call<T>(who, procedure, input, 'query');

function must<T>(answer: Answer<T>): T {
  if (!answer.ok) throw new Error(`expected success, got ${answer.code}`);
  return answer.data;
}

interface Details {
  status: string;
  version: number;
  installation: { installationId: string } | null;
  content: { name: string | null; photoIds: string[] } | null;
}
const get = async (spotId: string) => must(await query<Details>('admin', 'get', { spotId }));

/** A plate of OWNER, printed and installed at A with a complete card. */
async function installed(): Promise<{ spotId: string; version: number; installationId: string }> {
  const { spotId } = must(
    await call<{ spotId: string }>('admin', 'create', { ownerId: OWNER, requestId: randomUUID() }),
  );
  let { version } = must(await call('admin', 'confirmPrinted', { spotId, expectedVersion: 1 }));
  ({ version } = must(
    await call('owner', 'install', { spotId, expectedVersion: version, location: PLACE_A }),
  ));
  const installationId = (await get(spotId)).installation!.installationId;
  const { photoId } = must(
    await query<{ photoId: string }>('owner', 'photoUpload', {
      spotId,
      contentType: 'image/jpeg',
      size: 1000,
    }),
  );
  photos.put(installationId, photoId);
  ({ version } = must(
    await call('owner', 'updateContent', {
      spotId,
      expectedVersion: version,
      content: {
        name: 'Скамейка у фонтана',
        description: 'Металлическая табличка',
        findingInstructions: 'Слева от входа',
        photoIds: [photoId],
      },
    }),
  ));
  return { spotId, version, installationId };
}

async function active(): Promise<{ spotId: string; version: number; installationId: string }> {
  const plate = await installed();
  let { version } = must(
    await call('owner', 'submitForActivation', {
      spotId: plate.spotId,
      expectedVersion: plate.version,
    }),
  );
  ({ version } = must(
    await call('admin', 'activate', { spotId: plate.spotId, expectedVersion: version }),
  ));
  return { ...plate, version };
}

beforeAll(async () => {
  process.env['SPOT_ADMIN_CUSTOMER_ID'] = ADMIN;
  const tokens = new InMemoryAccessTokenVerifier();
  const directory = new InMemoryCustomerDirectory();
  for (const id of [ADMIN, OWNER, STRANGER]) {
    tokens.tokens.set(`t-${id}`, `auth0|${id}`);
    directory.active.set(`auth0|${id}`, id);
  }
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(ACCESS_TOKEN_VERIFIER)
    .useValue(tokens)
    .overrideProvider(CUSTOMER_DIRECTORY)
    .useValue(directory)
    .overrideProvider(SPOT_PHOTOS)
    .useValue(photos)
    .compile();
  app = moduleRef.createNestApplication();
  configureApp(app);
  await app.listen(0, '127.0.0.1');
  origin = await app.getUrl();
  db = await openSharedTestDatabase();
});

afterAll(async () => {
  if (db !== undefined) {
    const owners = [OWNER, ADMIN, STRANGER];
    const spots = `select id from spot where owner_id = any($1::uuid[])`;
    await db.pool.query(`delete from deo where aggregate_id in (${spots})`, [owners]);
    await db.pool.query(`delete from spot_creation where spot_id in (${spots})`, [owners]);
    await db.pool.query(
      `delete from spot_media where installation_id in
         (select id from spot_installation where spot_id in (${spots}))`,
      [owners],
    );
    await db.pool.query(`delete from spot_installation where spot_id in (${spots})`, [owners]);
    await db.pool.query(`delete from spot where owner_id = any($1::uuid[])`, [owners]);
    await db.close();
  }
  await app?.close();
  if (previousAdmin === undefined) delete process.env['SPOT_ADMIN_CUSTOMER_ID'];
  else process.env['SPOT_ADMIN_CUSTOMER_ID'] = previousAdmin;
});

describe('spot.create', () => {
  it('A1, A2: two concurrent creates with one key and a repeat give one plate, version 1', async () => {
    const input = { ownerId: OWNER, requestId: randomUUID() };
    const answers = await Promise.all([
      call<{ spotId: string; version: number }>('admin', 'create', input),
      call<{ spotId: string; version: number }>('admin', 'create', input),
    ]);
    const repeat = must(await call<{ spotId: string; version: number }>('admin', 'create', input));
    const [first, second] = answers.map(must);
    expect(second).toEqual(first);
    expect(repeat).toEqual({ spotId: first!.spotId, version: 1 });
    const { rows } = await db.pool.query(
      'select count(*)::int as n from spot_creation where spot_id = $1',
      [first!.spotId],
    );
    expect(rows[0]).toEqual({ n: 1 });
    const draft = await get(first!.spotId);
    expect(draft).toMatchObject({ status: 'draft', version: 1, installation: null, content: null });
  });

  it('A3: the same key for another owner is a conflict', async () => {
    const requestId = randomUUID();
    must(await call('admin', 'create', { ownerId: OWNER, requestId }));
    expect(await call('admin', 'create', { ownerId: STRANGER, requestId })).toEqual({
      ok: false,
      code: 'CONFLICT',
    });
  });

  it('G1: a customer without a role cannot create a plate', async () => {
    expect(
      await call('stranger', 'create', { ownerId: STRANGER, requestId: randomUUID() }),
    ).toEqual({ ok: false, code: 'FORBIDDEN' });
  });
});

describe('spot.generateQr', () => {
  it('A4: any number of downloads in both formats leaves the version as it was', async () => {
    const { spotId } = must(
      await call<{ spotId: string }>('admin', 'create', {
        ownerId: OWNER,
        requestId: randomUUID(),
      }),
    );
    for (const format of ['svg', 'png', 'svg', 'png'] as const) {
      const image = must(
        await query<{ mimeType: string; base64: string }>('owner', 'generateQr', {
          spotId,
          format,
        }),
      );
      expect(image.mimeType).toBe(format === 'svg' ? 'image/svg+xml' : 'image/png');
      expect(image.base64.length).toBeGreaterThan(100);
    }
    expect((await get(spotId)).version).toBe(1);
  });
});

describe('the life of a plate', () => {
  it('A9: installing before the print is confirmed is refused', async () => {
    const { spotId } = must(
      await call<{ spotId: string }>('admin', 'create', {
        ownerId: OWNER,
        requestId: randomUUID(),
      }),
    );
    expect(
      await call('owner', 'install', { spotId, expectedVersion: 1, location: PLACE_A }),
    ).toEqual({ ok: false, code: 'PRECONDITION_FAILED' });
  });

  it('C1, G8: an approved plate is visible to a signed-in visitor and refused to a guest', async () => {
    const { spotId, installationId } = await active();
    const view = must(
      await query<{ available: boolean; photos: string[] }>('stranger', 'view', { spotId }),
    );
    expect(view).toMatchObject({ available: true, name: 'Скамейка у фонтана' });
    expect(view.photos).toHaveLength(1);
    expect(view.photos[0]).toContain(installationId);
    expect(await query('guest', 'view', { spotId })).toEqual({ ok: false, code: 'UNAUTHORIZED' });
  });

  it('E1, E2: removed, then installed at B - same plate, new installation, empty card; A keeps its photos', async () => {
    const { spotId, version, installationId: atA } = await active();
    let next = must(await call('owner', 'remove', { spotId, expectedVersion: version }));
    expect(must(await query('stranger', 'view', { spotId }))).toEqual({ available: false });

    next = must(
      await call('owner', 'reinstall', {
        spotId,
        expectedVersion: next.version,
        location: PLACE_B,
      }),
    );
    const atB = await get(spotId);
    expect(atB.status).toBe('installed');
    expect(atB.installation!.installationId).not.toBe(atA);
    expect(atB.content).toEqual({
      name: null,
      description: null,
      findingInstructions: null,
      photoIds: [],
    });
    expect(must(await query('stranger', 'view', { spotId }))).toEqual({ available: false });

    const { rows } = await db.pool.query<{ id: string; removed: boolean; photos: number }>(
      `select i.id, i.removed_at is not null as removed,
              (select count(*)::int from spot_media m where m.installation_id = i.id) as photos
         from spot_installation i where i.spot_id = $1 order by i.installed_at`,
      [spotId],
    );
    expect(rows).toEqual([
      { id: atA, removed: true, photos: 1 },
      { id: atB.installation!.installationId, removed: false, photos: 0 },
    ]);
    expect(next.version).toBe(atB.version);
  });

  it('E7: a write-off of an active plate closes the installation and the card in one commit, with the reason', async () => {
    const { spotId, version } = await active();
    must(await call('admin', 'writeOff', { spotId, expectedVersion: version, reason: 'lost' }));
    const plate = await get(spotId);
    expect(plate).toMatchObject({ status: 'archived', installation: null });
    const { rows } = await db.pool.query<{ reason: string }>(
      `select payload->>'reason' as reason from deo
        where aggregate_id = $1 and version = $2 and subject = 'SPOT.UPDATED.WRITTEN_OFF'`,
      [spotId, plate.version],
    );
    expect(rows).toEqual([{ reason: 'lost' }]);
    expect(must(await query('stranger', 'view', { spotId }))).toEqual({ available: false });
  });

  it('a change of the card in INSTALLED is a STATE message naming the installation, without its text', async () => {
    const { spotId, version } = await installed();
    const { rows } = await db.pool.query<{ subject: string; payload: { changed: string[] } }>(
      'select subject, payload from deo where aggregate_id = $1 and version = $2',
      [spotId, version],
    );
    const state = rows.filter((row) => row.subject === 'SPOT.UPDATED.STATE');
    expect(state.map((row) => row.payload.changed)).toEqual([['installation']]);
    expect(rows.map((row) => row.subject)).toContain('SPOT.UPDATED.CONTENT_UPDATED');
    for (const row of rows) expect(JSON.stringify(row.payload)).not.toContain('Скамейка');
  });
});

describe('the outbox', () => {
  it('every command writes its events to deo: one state message per version, every business event, the actor', async () => {
    const plate = await installed();
    const { spotId } = plate;
    let version = plate.version;
    const step = async (who: Who, procedure: string, input: Record<string, unknown> = {}) => {
      ({ version } = must(
        await call(who, procedure, { spotId, expectedVersion: version, ...input }),
      ));
    };
    await step('owner', 'submitForActivation');
    await step('owner', 'correctLocation', { location: PLACE_B });
    await step('owner', 'submitForActivation');
    await step('admin', 'rejectActivation', { reason: 'Нет фото входа' });
    await step('owner', 'submitForActivation');
    await step('admin', 'activate');
    await step('owner', 'deactivate');
    await step('admin', 'reactivate');
    await step('owner', 'remove');
    await step('owner', 'reinstall', { location: PLACE_A });
    await step('admin', 'writeOff', { reason: 'destroyed' });
    const { spotId: draft } = must(
      await call<{ spotId: string }>('admin', 'create', {
        ownerId: OWNER,
        requestId: randomUUID(),
      }),
    );
    must(await call('admin', 'archive', { spotId: draft, expectedVersion: 1 }));

    const { rows } = await db.pool.query<{
      aggregate_id: string;
      subject: string;
      version: number;
      user_id: string | null;
      reason: string | null;
    }>(
      `select aggregate_id, subject, version::int, user_id, payload->>'reason' as reason
         from deo where aggregate_id = any($1::uuid[]) order by seq`,
      [[spotId, draft]],
    );
    const states = rows.filter((row) => row.subject.endsWith('.STATE'));
    expect(states.filter((row) => row.aggregate_id === spotId).map((row) => row.version)).toEqual(
      Array.from({ length: version }, (_, index) => index + 1),
    );
    expect(new Set(rows.map((row) => row.subject.split('.').at(-1)))).toEqual(
      new Set([
        'STATE',
        'PRINTED',
        'INSTALLED',
        'CONTENT_UPDATED',
        'ACTIVATION_REQUESTED',
        'LOCATION_CORRECTED',
        'ACTIVATION_INVALIDATED',
        'ACTIVATION_REJECTED',
        'ACTIVATED',
        'DEACTIVATED',
        'REACTIVATED',
        'REMOVED',
        'REINSTALLED',
        'WRITTEN_OFF',
        'ARCHIVED',
      ]),
    );
    expect(rows.find((row) => row.subject === 'SPOT.UPDATED.ACTIVATION_REJECTED')).toMatchObject({
      user_id: ADMIN,
      reason: 'Нет фото входа',
    });
    expect(rows.filter((row) => row.user_id === null)).toEqual([]);
  });
});

describe('concurrency and rows', () => {
  it('F1: remove and activate of one version at once - one commit, the other a version conflict', async () => {
    const plate = await installed();
    const { version } = must(
      await call('owner', 'submitForActivation', {
        spotId: plate.spotId,
        expectedVersion: plate.version,
      }),
    );
    const answers = await Promise.all([
      call('owner', 'remove', { spotId: plate.spotId, expectedVersion: version }),
      call('admin', 'activate', { spotId: plate.spotId, expectedVersion: version }),
    ]);
    expect(answers.filter((answer) => answer.ok)).toHaveLength(1);
    expect(answers.find((answer) => !answer.ok)).toEqual({ ok: false, code: 'CONFLICT' });
    const { rows } = await db.pool.query(
      `select count(*)::int as n from deo
        where aggregate_id = $1 and version = $2 and subject = 'SPOT.UPDATED.STATE'`,
      [plate.spotId, version + 1],
    );
    expect(rows[0]).toEqual({ n: 1 });
  });

  it('PostgreSQL refuses a second open installation and coordinates out of range', async () => {
    const { spotId } = await installed();
    const insert = (latitude: number) =>
      db.pool.query(
        `insert into spot_installation (id, spot_id, latitude, longitude, installed_at)
         values ($1, $2, $3, 0, now())`,
        [randomUUID(), spotId, latitude],
      );
    await expect(insert(10)).rejects.toThrow(/spot_installation_open_uq/);
    await expect(insert(90.5)).rejects.toThrow(/spot_installation_latitude_check/);
  });

  it('F5: a row that breaks the validate() table is not restored; an archived draft without printed_at is', async () => {
    const { spotId } = must(
      await call<{ spotId: string }>('admin', 'create', {
        ownerId: OWNER,
        requestId: randomUUID(),
      }),
    );
    must(await call('admin', 'archive', { spotId, expectedVersion: 1 }));
    expect((await get(spotId)).status).toBe('archived');

    const broken = must(
      await call<{ spotId: string }>('admin', 'create', {
        ownerId: OWNER,
        requestId: randomUUID(),
      }),
    );
    must(await call('admin', 'confirmPrinted', { spotId: broken.spotId, expectedVersion: 1 }));
    await db.pool.query(`update spot set status = 'active' where id = $1`, [broken.spotId]);
    expect(await query('admin', 'get', { spotId: broken.spotId })).toEqual({
      ok: false,
      code: 'INTERNAL_SERVER_ERROR',
    });
  });
});

describe('access', () => {
  it('G1, G2, G5: another customer sees nothing, and a filter never widens the scope', async () => {
    const { spotId } = await installed();
    expect(await query('stranger', 'get', { spotId })).toEqual({ ok: false, code: 'NOT_FOUND' });
    const theirs = must(
      await query<{ items: unknown[]; total: number }>('stranger', 'search', {
        filter: { ownerId: { operator: 'eq', value: OWNER } },
        page: { total: true },
      }),
    );
    expect(theirs).toEqual({ items: [], total: 0 });
  });

  it('G3: the owner cannot approve their own plate', async () => {
    const plate = await installed();
    const { version } = must(
      await call('owner', 'submitForActivation', {
        spotId: plate.spotId,
        expectedVersion: plate.version,
      }),
    );
    expect(
      await call('owner', 'activate', { spotId: plate.spotId, expectedVersion: version }),
    ).toEqual({
      ok: false,
      code: 'FORBIDDEN',
    });
  });

  it('G6: for a signed-in visitor a hidden plate and an unknown id answer the same', async () => {
    const { spotId } = await installed();
    expect(must(await query('stranger', 'view', { spotId }))).toEqual({ available: false });
    expect(must(await query('stranger', 'view', { spotId: randomUUID() }))).toEqual({
      available: false,
    });
  });

  it('G11: a visitor gets no upload link', async () => {
    const { spotId } = await installed();
    expect(
      await query('stranger', 'photoUpload', { spotId, contentType: 'image/png', size: 10 }),
    ).toEqual({ ok: false, code: 'NOT_FOUND' });
  });

  it('search: the owner finds their plate by a part of the open installation name', async () => {
    const { spotId } = await installed();
    const found = must(
      await query<{ items: { spotId: string; name: string | null }[]; total: number }>(
        'owner',
        'search',
        {
          filter: {
            installation: { name: { operator: 'contains', value: 'ФОНТАН' } },
            status: { operator: 'eq', value: 'installed' },
          },
          sort: [{ field: 'createdAt', direction: 'desc' }],
          page: { limit: 100, total: true },
        },
      ),
    );
    expect(found.items.map((item) => item.spotId)).toContain(spotId);
    expect(found.items.every((item) => item.name === 'Скамейка у фонтана')).toBe(true);
    expect(found.total).toBe(found.items.length);
  });
});
