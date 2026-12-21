import { createHash, createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { SpotPhotos } from '../application/ports/spot-photos.port.js';
import {
  DisabledSpotPhotos,
  SpacesSpotPhotos,
  spotPhotosConfig,
  type SpotPhotosConfig,
} from './spot-photos.adapter.js';

const CONFIG: SpotPhotosConfig = {
  endpoint: 'https://fra1.digitaloceanspaces.com',
  region: 'fra1',
  bucket: 'cp-spot-photos',
  accessKeyId: 'DO00TESTACCESSKEY',
  secretAccessKey: 'test-only-secret-key',
};
const NOW = new Date('2026-12-20T10:11:12.345Z');
const clock = { now: () => NOW };
const INSTALLATION = '7d1c2b3a-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const PHOTO_A = '11111111-2222-4333-8444-555555555555';
const PHOTO_B = '66666666-7777-4888-9999-aaaaaaaaaaaa';
const MB = 1024 * 1024;

type Answer = { status: number; type?: string; length?: number } | 'network-error';

/** A storage that answers HEAD per object key and records what it was asked. */
function fakeStorage(answers: Record<string, Answer>) {
  const requests: { method: string; url: URL; headers: Headers }[] = [];
  const fetchFn: typeof fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    requests.push({ method: init?.method ?? 'GET', url, headers: new Headers(init?.headers) });
    const answer = answers[url.pathname.split('/').slice(2).join('/')] ?? { status: 404 };
    if (answer === 'network-error') return Promise.reject(new TypeError('fetch failed'));
    const headers = new Headers();
    if (answer.type !== undefined) headers.set('content-type', answer.type);
    if (answer.length !== undefined) headers.set('content-length', String(answer.length));
    return Promise.resolve(new Response(null, { status: answer.status, headers }));
  };
  return { fetchFn, requests };
}

const rfc3986 = (value: string) =>
  encodeURIComponent(value).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );

/** SigV4 query signing written from the AWS documentation, to check the adapter's links independently. */
function expectedSignature(url: URL, method: string, headers: Record<string, string>): string {
  const query = [...url.searchParams]
    .filter(([key]) => key !== 'X-Amz-Signature')
    .map(([key, value]) => `${rfc3986(key)}=${rfc3986(value)}`)
    .sort()
    .join('&');
  const all = { ...headers, host: url.host };
  const names = Object.keys(all).sort();
  const canonical = [
    method,
    url.pathname,
    query,
    names.map((name) => `${name}:${all[name as keyof typeof all]}\n`).join(''),
    names.join(';'),
    'UNSIGNED-PAYLOAD',
  ].join('\n');
  const scope = `20261220/${CONFIG.region}/s3/aws4_request`;
  const toSign = [
    'AWS4-HMAC-SHA256',
    '20261220T101112Z',
    scope,
    createHash('sha256').update(canonical).digest('hex'),
  ].join('\n');
  const key = ['20261220', CONFIG.region, 's3', 'aws4_request'].reduce<Buffer | string>(
    (k, part) => createHmac('sha256', k).update(part).digest(),
    `AWS4${CONFIG.secretAccessKey}`,
  );
  return createHmac('sha256', key).update(toSign).digest('hex');
}

describe('SpacesSpotPhotos', () => {
  describe('uploadUrl', () => {
    const upload = {
      installationId: INSTALLATION,
      photoId: PHOTO_A,
      contentType: 'image/jpeg',
      size: 2 * MB,
    };

    it('presigns a PUT of {installationId}/{photoId} for 5 minutes, binding the type and size', async () => {
      const link = new URL(
        await new SpacesSpotPhotos(CONFIG, clock, fakeStorage({}).fetchFn).uploadUrl(upload),
      );
      expect(`${link.origin}${link.pathname}`).toBe(
        `https://fra1.digitaloceanspaces.com/cp-spot-photos/${INSTALLATION}/${PHOTO_A}`,
      );
      expect(link.searchParams.get('X-Amz-Expires')).toBe('300');
      expect(link.searchParams.get('X-Amz-Date')).toBe('20261220T101112Z');
      expect(link.searchParams.get('X-Amz-Credential')).toBe(
        'DO00TESTACCESSKEY/20261220/fra1/s3/aws4_request',
      );
      expect(link.searchParams.get('X-Amz-SignedHeaders')).toBe('content-length;content-type;host');
      expect(link.searchParams.get('X-Amz-Signature')).toBe(
        expectedSignature(link, 'PUT', {
          'content-length': String(2 * MB),
          'content-type': 'image/jpeg',
        }),
      );
    });

    it('signs the same link for the same clock and keys, and another for another size', async () => {
      const photos = new SpacesSpotPhotos(CONFIG, clock, fakeStorage({}).fetchFn);
      expect(await photos.uploadUrl(upload)).toBe(await photos.uploadUrl(upload));
      expect(await photos.uploadUrl({ ...upload, size: 2 * MB + 1 })).not.toBe(
        await photos.uploadUrl(upload),
      );
    });

    it('does not reach the storage', async () => {
      const storage = fakeStorage({});
      await new SpacesSpotPhotos(CONFIG, clock, storage.fetchFn).uploadUrl(upload);
      expect(storage.requests).toEqual([]);
    });
  });

  describe('areUploaded', () => {
    const check = (answers: Record<string, Answer>, ids = [PHOTO_A, PHOTO_B]) =>
      new SpacesSpotPhotos(CONFIG, clock, fakeStorage(answers).fetchFn).areUploaded(
        INSTALLATION,
        ids,
      );
    const ok: Answer = { status: 200, type: 'image/webp', length: 10 * MB };

    it('is true when every photo is stored with an allowed type and at most 10 MB', async () => {
      expect(
        await check({
          [`${INSTALLATION}/${PHOTO_A}`]: { status: 200, type: 'image/jpeg', length: 1 },
          [`${INSTALLATION}/${PHOTO_B}`]: ok,
        }),
      ).toBe(true);
    });

    it('is false when one photo is missing', async () => {
      expect(await check({ [`${INSTALLATION}/${PHOTO_A}`]: ok })).toBe(false);
    });

    it('is false when a photo has another type', async () => {
      expect(
        await check({
          [`${INSTALLATION}/${PHOTO_A}`]: ok,
          [`${INSTALLATION}/${PHOTO_B}`]: { status: 200, type: 'image/gif', length: 1 },
        }),
      ).toBe(false);
    });

    it('is false when a photo is larger than 10 MB', async () => {
      expect(
        await check({
          [`${INSTALLATION}/${PHOTO_A}`]: ok,
          [`${INSTALLATION}/${PHOTO_B}`]: { status: 200, type: 'image/png', length: 10 * MB + 1 },
        }),
      ).toBe(false);
    });

    it('is false when the storage gives no size', async () => {
      expect(
        await check({ [`${INSTALLATION}/${PHOTO_A}`]: { status: 200, type: 'image/png' } }, [
          PHOTO_A,
        ]),
      ).toBe(false);
    });

    it('throws on a storage error and on a network failure, without a link in the message (ERR-3, ERR-6)', async () => {
      await expect(check({ [`${INSTALLATION}/${PHOTO_A}`]: { status: 500 } })).rejects.toThrow(
        'photo storage answered HEAD with 500',
      );
      await expect(check({ [`${INSTALLATION}/${PHOTO_A}`]: { status: 403 } })).rejects.toThrow(
        /403/,
      );
      await expect(check({ [`${INSTALLATION}/${PHOTO_A}`]: 'network-error' })).rejects.toThrow(
        'photo storage is unreachable',
      );
    });

    it('asks with a signed HEAD of the object key', async () => {
      const storage = fakeStorage({ [`${INSTALLATION}/${PHOTO_A}`]: ok });
      await new SpacesSpotPhotos(CONFIG, clock, storage.fetchFn).areUploaded(INSTALLATION, [
        PHOTO_A,
      ]);
      expect(storage.requests).toHaveLength(1);
      const [request] = storage.requests;
      expect(request!.method).toBe('HEAD');
      expect(request!.url.toString()).toBe(
        `https://fra1.digitaloceanspaces.com/cp-spot-photos/${INSTALLATION}/${PHOTO_A}`,
      );
      expect(request!.headers.get('authorization')).toMatch(
        /^AWS4-HMAC-SHA256 Credential=DO00TESTACCESSKEY\/20261220\/fra1\/s3\/aws4_request, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/,
      );
    });
  });

  describe('viewUrls', () => {
    it('links each stored photo for 10 minutes in the given order and leaves out a missing one (G12)', async () => {
      const storage = fakeStorage({
        [`${INSTALLATION}/${PHOTO_A}`]: { status: 200, type: 'image/png', length: 5 },
        [`${INSTALLATION}/${PHOTO_B}`]: { status: 200, type: 'image/png', length: 5 },
      });
      const gone = '00000000-0000-4000-8000-000000000000';
      const links = await new SpacesSpotPhotos(CONFIG, clock, storage.fetchFn).viewUrls(
        INSTALLATION,
        [PHOTO_B, gone, PHOTO_A],
      );
      expect(links.map((link) => new URL(link).pathname)).toEqual([
        `/cp-spot-photos/${INSTALLATION}/${PHOTO_B}`,
        `/cp-spot-photos/${INSTALLATION}/${PHOTO_A}`,
      ]);
      for (const link of links.map((l) => new URL(l))) {
        expect(link.searchParams.get('X-Amz-Expires')).toBe('600');
        expect(link.searchParams.get('X-Amz-SignedHeaders')).toBe('host');
        expect(link.searchParams.get('X-Amz-Signature')).toBe(expectedSignature(link, 'GET', {}));
      }
    });

    it('throws when the storage fails', async () => {
      const storage = fakeStorage({ [`${INSTALLATION}/${PHOTO_A}`]: { status: 503 } });
      await expect(
        new SpacesSpotPhotos(CONFIG, clock, storage.fetchFn).viewUrls(INSTALLATION, [PHOTO_A]),
      ).rejects.toThrow('photo storage answered HEAD with 503');
    });
  });
});

describe('DisabledSpotPhotos', () => {
  const photos: SpotPhotos = new DisabledSpotPhotos();

  it('has nothing uploaded and nothing to show', async () => {
    expect(await photos.areUploaded(INSTALLATION, [PHOTO_A])).toBe(false);
    expect(await photos.areUploaded(INSTALLATION, [])).toBe(true);
    expect(await photos.viewUrls(INSTALLATION, [PHOTO_A])).toEqual([]);
  });

  it('refuses an upload link', async () => {
    const upload = {
      installationId: INSTALLATION,
      photoId: PHOTO_A,
      contentType: 'image/png',
      size: 1,
    };
    await expect(photos.uploadUrl(upload)).rejects.toThrow(
      'photo storage is not configured (SPOT_PHOTOS_*)',
    );
  });
});

describe('spotPhotosConfig', () => {
  const full = {
    SPOT_PHOTOS_ENDPOINT: 'https://fra1.digitaloceanspaces.com/',
    SPOT_PHOTOS_REGION: 'fra1',
    SPOT_PHOTOS_BUCKET: 'cp-spot-photos',
    SPOT_PHOTOS_ACCESS_KEY_ID: 'DO00TESTACCESSKEY',
    SPOT_PHOTOS_SECRET_ACCESS_KEY: 'test-only-secret-key',
  };

  it('is null when nothing is set or everything is empty (photos off, ADR-033 item 11)', () => {
    expect(spotPhotosConfig({})).toBeNull();
    expect(
      spotPhotosConfig(Object.fromEntries(Object.keys(full).map((name) => [name, ' ']))),
    ).toBeNull();
  });

  it('reads every setting and drops a trailing slash of the endpoint', () => {
    expect(spotPhotosConfig(full)).toEqual({ ...CONFIG });
  });

  it('refuses a partial set, naming what is missing and never a value', () => {
    const partial = { ...full, SPOT_PHOTOS_BUCKET: '', SPOT_PHOTOS_SECRET_ACCESS_KEY: undefined };
    expect(() => spotPhotosConfig(partial)).toThrow(
      'photo storage is half configured: set SPOT_PHOTOS_BUCKET, SPOT_PHOTOS_SECRET_ACCESS_KEY or none of SPOT_PHOTOS_*',
    );
    expect(() => spotPhotosConfig({ SPOT_PHOTOS_ACCESS_KEY_ID: 'DO00TESTACCESSKEY' })).toThrow(
      /^(?!.*DO00TESTACCESSKEY).*half configured/,
    );
  });

  it('refuses an endpoint that is not a URL', () => {
    expect(() =>
      spotPhotosConfig({ ...full, SPOT_PHOTOS_ENDPOINT: 'fra1.digitaloceanspaces.com' }),
    ).toThrow('SPOT_PHOTOS_ENDPOINT is not a URL');
  });
});
