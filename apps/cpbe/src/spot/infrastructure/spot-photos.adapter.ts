import type { Clock } from '@bf/kernel';
import { AwsV4Signer } from 'aws4fetch';
import type { SpotPhotoUpload, SpotPhotos } from '../application/ports/spot-photos.port.js';

/** Where the photos live: one bucket of an S3-compatible storage, DigitalOcean Spaces in production (ADR-033). */
export interface SpotPhotosConfig {
  /** The regional endpoint without the bucket, e.g. `https://fra1.digitaloceanspaces.com`. */
  readonly endpoint: string;
  readonly region: string;
  readonly bucket: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
}

const ENV = {
  endpoint: 'SPOT_PHOTOS_ENDPOINT',
  region: 'SPOT_PHOTOS_REGION',
  bucket: 'SPOT_PHOTOS_BUCKET',
  accessKeyId: 'SPOT_PHOTOS_ACCESS_KEY_ID',
  secretAccessKey: 'SPOT_PHOTOS_SECRET_ACCESS_KEY',
} as const satisfies Record<keyof SpotPhotosConfig, string>;

/**
 * The storage settings from the environment. None set means photos are off (ADR-033 item 11); a partial set is a
 * deployment mistake, so it stops the start instead of failing on the first upload. Only names reach the message.
 */
export function spotPhotosConfig(env: NodeJS.ProcessEnv = process.env): SpotPhotosConfig | null {
  const entries = Object.entries(ENV).map(
    ([field, name]) => [field, env[name]?.trim() ?? ''] as const,
  );
  const missing = entries
    .filter(([, value]) => value === '')
    .map(([field]) => ENV[field as keyof SpotPhotosConfig]);
  if (missing.length === entries.length) return null;
  if (missing.length > 0) {
    throw new Error(
      `photo storage is half configured: set ${missing.join(', ')} or none of SPOT_PHOTOS_*`,
    );
  }
  const config = Object.fromEntries(entries) as unknown as SpotPhotosConfig;
  if (!URL.canParse(config.endpoint)) throw new Error(`${ENV.endpoint} is not a URL`);
  return { ...config, endpoint: config.endpoint.replace(/\/+$/, '') };
}

// The browser has 5 minutes to start the upload it asked for; a view link lives 10 minutes (spec, Interface contracts).
const UPLOAD_EXPIRES_SECONDS = 5 * 60;
const VIEW_EXPIRES_SECONDS = 10 * 60;
// The same allowlist the request DTO checks, read again from storage: the browser could have uploaded something else.
const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_BYTES = 10 * 1024 * 1024;

type Head = { readonly found: false } | { readonly found: true; readonly allowed: boolean };

/**
 * The photos in an S3-compatible bucket under `{installationId}/{photoId}` (ADR-033 items 10, 15), addressed path-style.
 * The browser uploads and downloads through presigned links, so the files never pass through the backend. Signed links
 * are credentials: they are never logged or put in an error (ERR-6, ADR-033 item 13).
 *
 * Built by the module's factory provider, not by class injection: the config may be null and then
 * `DisabledSpotPhotos` takes this place. `fetch` is a constructor argument as the test seam (TST-5).
 */
export class SpacesSpotPhotos implements SpotPhotos {
  constructor(
    private readonly config: SpotPhotosConfig,
    private readonly clock: Clock,
    private readonly fetchFn: typeof fetch = (input, init) => globalThis.fetch(input, init),
  ) {}

  async areUploaded(installationId: string, photoIds: readonly string[]): Promise<boolean> {
    const heads = await Promise.all(photoIds.map((photoId) => this.head(installationId, photoId)));
    return heads.every((head) => head.found && head.allowed);
  }

  uploadUrl(upload: SpotPhotoUpload): Promise<string> {
    // aws4fetch signs content-type and content-length only as headers (allHeaders), not as query parameters: they are
    // listed in X-Amz-SignedHeaders, so the browser must send exactly the announced type and size or the storage
    // refuses the upload with SignatureDoesNotMatch.
    return this.presign('PUT', upload.installationId, upload.photoId, UPLOAD_EXPIRES_SECONDS, {
      'content-type': upload.contentType,
      'content-length': String(upload.size),
    });
  }

  async viewUrls(installationId: string, photoIds: readonly string[]): Promise<string[]> {
    const heads = await Promise.all(photoIds.map((photoId) => this.head(installationId, photoId)));
    // A file that is gone is left out (G12); the rest keep the card's order.
    const present = photoIds.filter((_, i) => heads[i]!.found);
    return Promise.all(
      present.map((photoId) => this.presign('GET', installationId, photoId, VIEW_EXPIRES_SECONDS)),
    );
  }

  /**
   * One object's metadata. The request is signed in the Authorization header, so its URL holds no credential and may
   * travel in an error's cause. Only 404 is an answer; anything else - a refused key, a storage outage, a network
   * failure - is a technical failure and throws (ERR-3).
   */
  private async head(installationId: string, photoId: string): Promise<Head> {
    const signed = await new AwsV4Signer({
      ...this.credentials(),
      method: 'HEAD',
      url: this.objectUrl(installationId, photoId).toString(),
    }).sign();
    let response: Response;
    try {
      response = await this.fetchFn(signed.url, { method: 'HEAD', headers: signed.headers });
    } catch (cause) {
      throw new Error('photo storage is unreachable', { cause });
    }
    if (response.status === 404) return { found: false };
    if (response.status !== 200)
      throw new Error(`photo storage answered HEAD with ${response.status}`);
    const type = (response.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
    const length = Number(response.headers.get('content-length') ?? Number.NaN);
    return {
      found: true,
      allowed: ALLOWED_TYPES.has(type) && Number.isInteger(length) && length <= MAX_BYTES,
    };
  }

  private async presign(
    method: 'GET' | 'PUT',
    installationId: string,
    photoId: string,
    expiresSeconds: number,
    headers: Record<string, string> = {},
  ): Promise<string> {
    const url = this.objectUrl(installationId, photoId);
    url.searchParams.set('X-Amz-Expires', String(expiresSeconds));
    const signed = await new AwsV4Signer({
      ...this.credentials(),
      method,
      url: url.toString(),
      headers,
      signQuery: true,
      allHeaders: true,
    }).sign();
    return signed.url.toString();
  }

  private objectUrl(installationId: string, photoId: string): URL {
    const key = `${encodeURIComponent(installationId)}/${encodeURIComponent(photoId)}`;
    return new URL(`${this.config.endpoint}/${encodeURIComponent(this.config.bucket)}/${key}`);
  }

  private credentials() {
    return {
      accessKeyId: this.config.accessKeyId,
      secretAccessKey: this.config.secretAccessKey,
      // The endpoint is not an amazonaws.com host, so aws4fetch cannot guess them.
      service: 's3',
      region: this.config.region,
      // The signing time comes from the clock port, so a test signs deterministically (DEP-6).
      datetime: this.clock
        .now()
        .toISOString()
        .replace(/[:-]|\.\d{3}/g, ''),
    };
  }
}

/** Photos switched off (no SPOT_PHOTOS_*, ADR-033 item 11): nothing is stored, so nothing is uploaded or shown. */
export class DisabledSpotPhotos implements SpotPhotos {
  areUploaded(_installationId: string, photoIds: readonly string[]): Promise<boolean> {
    return Promise.resolve(photoIds.length === 0);
  }

  uploadUrl(): Promise<string> {
    return Promise.reject(new Error('photo storage is not configured (SPOT_PHOTOS_*)'));
  }

  viewUrls(): Promise<string[]> {
    return Promise.resolve([]);
  }
}
