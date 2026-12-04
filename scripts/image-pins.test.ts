// Image pins (IMG-1, ADR-025): the check without network, and the bump against a fake registry.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import {
  anyRegistry,
  apply,
  bumps,
  COOLDOWN_DAYS,
  problems,
  readPins,
  type Pin,
  type Registry,
} from './image-pins.ts';

const scratch = mkdtempSync(join(tmpdir(), 'image-pins-'));
after(() => rmSync(scratch, { recursive: true, force: true }));

const digest = (c: string) => `sha256:${c.repeat(64)}`;
const NOW = new Date('2026-12-01T00:00:00Z');
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000);

function repo(nodeTag: string, backendDigest: string, frontendDigest = backendDigest): string {
  const root = mkdtempSync(join(scratch, 'repo-'));
  for (const [app, d] of [
    ['backend', backendDigest],
    ['frontend', frontendDigest],
  ] as const) {
    mkdirSync(join(root, 'apps', app), { recursive: true });
    writeFileSync(
      join(root, 'apps', app, 'Dockerfile'),
      `FROM node:${nodeTag}@${d} AS base\nFROM base AS build\nFROM node:${nodeTag}@${d} AS runtime\n`,
    );
  }
  mkdirSync(join(root, 'scripts'));
  writeFileSync(
    join(root, 'compose.yaml'),
    `services:\n  nats-box:\n    image: natsio/nats-box:0.20.0@${digest('1')}\n  debezium:\n    image: quay.io/debezium/server:3.7.0.Final@${digest('2')}\n`,
  );
  for (const [dir, repository, tag, d] of [
    ['debezium', 'quay.io/debezium/server', '3.7.0.Final', digest('2')],
    ['nats-streams', 'natsio/nats-box', '0.20.0', digest('1')],
  ] as const) {
    mkdirSync(join(root, 'deploy', dir), { recursive: true });
    writeFileSync(
      join(root, 'deploy', dir, 'values.yaml'),
      `image:\n  repository: ${repository}\n  # Pinned by digest.\n  tag: ${tag}\n  digest: ${d}\n\nurl: x\n`,
    );
  }
  writeFileSync(
    join(root, 'scripts/image-check.ts'),
    `const HADOLINT = 'hadolint/hadolint:v2.15.1@${digest('b')}';\nconst TRIVY = 'aquasec/trivy:0.76.1@${digest('c')}';\n`,
  );
  return root;
}

describe('the check', () => {
  it('reads the node pins of every Dockerfile and the tool pins', () => {
    const pins = readPins(repo('26.13.0-slim', digest('a')));
    assert.deepEqual(
      pins.map((p) => `${p.file} ${p.repo}:${p.tag}`),
      [
        'apps/backend/Dockerfile node:26.13.0-slim',
        'apps/backend/Dockerfile node:26.13.0-slim',
        'apps/frontend/Dockerfile node:26.13.0-slim',
        'apps/frontend/Dockerfile node:26.13.0-slim',
        'scripts/image-check.ts hadolint/hadolint:v2.15.1',
        'scripts/image-check.ts aquasec/trivy:0.76.1',
        'compose.yaml natsio/nats-box:0.20.0',
        'compose.yaml quay.io/debezium/server:3.7.0.Final',
        'deploy/debezium/values.yaml quay.io/debezium/server:3.7.0.Final',
        'deploy/nats-streams/values.yaml natsio/nats-box:0.20.0',
      ],
    );
  });

  it('fails, naming the files, when compose and values hold different digests for one image', () => {
    const root = repo('26.13.0-slim', digest('a'));
    const path = join(root, 'deploy/debezium/values.yaml');
    writeFileSync(path, readFileSync(path, 'utf8').replace(digest('2'), digest('9')));
    const found = problems(readPins(root), '26.13.0').join('\n');
    assert.match(found, /quay\.io\/debezium\/server:3\.7\.0\.Final holds different digests/);
    assert.match(found, /compose\.yaml/);
    assert.match(found, /deploy\/debezium\/values\.yaml/);
  });

  it('passes when the tag equals .nvmrc and the digests agree', () => {
    assert.deepEqual(problems(readPins(repo('26.13.0-slim', digest('a'))), '26.13.0'), []);
  });

  it('fails when the node tag is not .nvmrc', () => {
    assert.match(
      problems(readPins(repo('26.12.0-slim', digest('a'))), '26.13.0')[0] ?? '',
      /not node:26\.13\.0-slim/,
    );
  });

  it('fails when two Dockerfiles pin different digests', () => {
    assert.match(
      problems(readPins(repo('26.13.0-slim', digest('a'), digest('d'))), '26.13.0').join('\n'),
      /differ in digest/,
    );
  });

  it('holds for the pins of this repository', () => {
    const root = join(import.meta.dirname, '..');
    assert.deepEqual(
      problems(readPins(root), readFileSync(join(root, '.nvmrc'), 'utf8').trim()),
      [],
    );
  });
});

describe('the bump', () => {
  const registry =
    (published: Record<string, { digest: string; created: Date }>): Registry =>
    async (name, tag) => {
      const found = published[`${name}:${tag}`];
      if (!found) throw new Error(`unknown ${name}:${tag}`);
      return found;
    };

  it(`writes a new digest only after ${COOLDOWN_DAYS} days`, async () => {
    const root = repo('26.13.0-slim', digest('a'));
    const pins = readPins(root);
    const all = await bumps(
      pins,
      registry({
        'node:26.13.0-slim': { digest: digest('e'), created: daysAgo(COOLDOWN_DAYS) },
        'hadolint/hadolint:v2.15.1': { digest: digest('f'), created: daysAgo(1) },
        'aquasec/trivy:0.76.1': { digest: digest('c'), created: daysAgo(30) },
        'natsio/nats-box:0.20.0': { digest: digest('1'), created: daysAgo(30) },
        'quay.io/debezium/server:3.7.0.Final': { digest: digest('2'), created: daysAgo(30) },
      }),
      NOW,
    );
    assert.deepEqual(
      all.map((b) => `${b.pin.repo} ${b.due}`),
      ['node true', 'node true', 'node true', 'node true', 'hadolint/hadolint false'],
    );
    apply(
      root,
      all.filter((b) => b.due),
    );
    const after: Pin[] = readPins(root);
    assert.ok(after.filter((p) => p.repo === 'node').every((p) => p.digest === digest('e')));
    assert.equal(after.find((p) => p.repo === 'hadolint/hadolint')?.digest, digest('b'));
    assert.deepEqual(problems(after, '26.13.0'), []);
  });

  it('finds nothing to do when the registry serves the pinned digests', async () => {
    const all = await bumps(
      readPins(repo('26.13.0-slim', digest('a'))),
      registry({
        'node:26.13.0-slim': { digest: digest('a'), created: daysAgo(40) },
        'hadolint/hadolint:v2.15.1': { digest: digest('b'), created: daysAgo(40) },
        'aquasec/trivy:0.76.1': { digest: digest('c'), created: daysAgo(40) },
        'natsio/nats-box:0.20.0': { digest: digest('1'), created: daysAgo(40) },
        'quay.io/debezium/server:3.7.0.Final': { digest: digest('2'), created: daysAgo(40) },
      }),
      NOW,
    );
    assert.deepEqual(all, []);
  });
});

describe('writing both formats', () => {
  it('moves compose and values to the new digest together', async () => {
    const root = repo('26.13.0-slim', digest('a'));
    const current: Record<string, string> = {
      node: digest('a'),
      'hadolint/hadolint': digest('b'),
      'aquasec/trivy': digest('c'),
      'natsio/nats-box': digest('1'),
      'quay.io/debezium/server': digest('7'),
    };
    const all = await bumps(
      readPins(root),
      async (name) => ({ digest: current[name] ?? '', created: daysAgo(30) }),
      NOW,
    );
    assert.deepEqual(
      all.map((b) => b.pin.file),
      ['compose.yaml', 'deploy/debezium/values.yaml'],
    );
    apply(root, all);
    const pins = readPins(root).filter((p) => p.repo === 'quay.io/debezium/server');
    assert.equal(pins.length, 2);
    assert.ok(pins.every((p) => p.digest === digest('7')));
    assert.deepEqual(problems(readPins(root), '26.13.0'), []);
    assert.match(
      readFileSync(join(root, 'deploy/debezium/values.yaml'), 'utf8'),
      /# Pinned by digest\./,
    );
  });
});

describe('quay.io', () => {
  it('reads the digest and the build time from the registry API', async () => {
    const real = globalThis.fetch;
    const seen: string[] = [];
    const json = (body: unknown, headers: Record<string, string> = {}) =>
      new Response(JSON.stringify(body), { status: 200, headers });
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = String(input);
      seen.push(url);
      if (url.startsWith('https://quay.io/v2/auth')) return json({ token: 't' });
      if (url.endsWith('/manifests/3.7.0.Final'))
        return json(
          {
            manifests: [{ digest: digest('5'), platform: { os: 'linux', architecture: 'amd64' } }],
          },
          { 'docker-content-digest': digest('4') },
        );
      if (url.endsWith(`/manifests/${digest('5')}`))
        return json({ config: { digest: digest('6') } });
      if (url.endsWith(`/blobs/${digest('6')}`)) return json({ created: '2026-11-06T00:00:00Z' });
      return new Response('', { status: 404 });
    }) as typeof fetch;
    try {
      const published = await anyRegistry('quay.io/debezium/server', '3.7.0.Final');
      assert.equal(published.digest, digest('4'));
      assert.equal(published.created.toISOString(), '2026-11-06T00:00:00.000Z');
      assert.ok(seen.every((url) => url.startsWith('https://quay.io/')));
      assert.ok(
        seen.some((url) => url.startsWith('https://quay.io/v2/debezium/server/manifests/')),
      );
    } finally {
      globalThis.fetch = real;
    }
  });
});
