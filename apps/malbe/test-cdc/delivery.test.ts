// The delivery of CDC end to end (ADR-021 item 25, backlog TEST-5): the platform migrations and this backend's on mal_test,
// Debezium Server of compose.yaml with the settings file of the cluster (deploy/debezium), NATS of compose.yaml.
// An outbox row reaches its stream under the subject of the row with the event id as Nats-Msg-Id; a change of another
// published table reaches MAL_CDC as mal.<schema>.<table>; no outbox row reaches MAL_CDC. Runs as doadmin (ADR-021 item 12).
//
//   pnpm local:up && pnpm cdc:test:malbe     the DB_* settings name mal_test (AGENTS.md); NATS_URL defaults to localhost
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { after, before, describe, it } from 'node:test';
import pg from 'pg';
import { assertConnectedToTestDatabase, assertTestDatabase } from '@bf/test-db';
import { connectionString, migrate, PLATFORM_MIGRATIONS_DIR } from '@bf/migrate';
import { JetStreamApiError, NatsLite, type StoredMessage } from './nats-lite.ts';

const ROOT = resolve(import.meta.dirname, '../../..');
// This backend's own migrations; the runner applies the platform migrations of @bf/migrate before them.
const MIGRATIONS_DIR = resolve(import.meta.dirname, '../migrations');
// The CDC stream of this backend's database (deploy/nats-streams/streams/MAL_CDC.json) and the prefix Debezium puts on
// its subjects: the name of the product's database, mal (ADR-021).
const PREFIX = 'mal';
const CDC_STREAM = 'MAL_CDC';
// Only this test's stream: it captures the subjects of the test's outbox rows, so a developer's own streams are untouched.
const OUTBOX_STREAM = 'CDC_TEST_OUTBOX';
const OUTBOX_SUBJECTS = 'CDCTEST.>';
const DEADLINE_MS = 120_000;

const env = process.env;
const database = env.DB_NAME ?? '';
assertTestDatabase(database);
const url = connectionString(env);
const slot = `${database}_slot`;

function compose(args: string[]): void {
  const result = spawnSync('docker', ['compose', '--profile', 'cdc', ...args], {
    cwd: ROOT,
    env: { ...env, DEBEZIUM_DATABASE: database, DEBEZIUM_TOPIC_PREFIX: PREFIX },
    encoding: 'utf8',
  });
  if (result.status !== 0) {
    // An unhealthy Debezium says why only in its own log; without it a CI failure cannot be read.
    const logs = spawnSync(
      'docker',
      ['compose', '--profile', 'cdc', 'logs', '--tail', '120', 'debezium'],
      {
        cwd: ROOT,
        encoding: 'utf8',
      },
    );
    throw new Error(`docker compose ${args.join(' ')}: ${result.stderr}\n${logs.stdout}`);
  }
}

async function eventually(what: string, find: () => Promise<StoredMessage | undefined>) {
  const until = Date.now() + DEADLINE_MS;
  for (;;) {
    const found = await find();
    if (found) return found;
    if (Date.now() > until) assert.fail(`${what}: nothing within ${DEADLINE_MS / 1000} s`);
    await new Promise((done) => setTimeout(done, 1000));
  }
}

// node:test returns promises from describe and it; the runner awaits them itself.
void describe('CDC delivery through Debezium (ADR-021 item 25)', () => {
  const db = new pg.Client({ connectionString: url });
  let nats: NatsLite;
  let createdCdc = false;

  before(async () => {
    await db.connect();
    await assertConnectedToTestDatabase(db);
    // The slot statement of the migration once more: the test drops the slot at the end, the history keeps the file.
    await migrate(url, MIGRATIONS_DIR);
    await db.query(readFileSync(resolve(PLATFORM_MIGRATIONS_DIR, '0002_slot.nTx.sql'), 'utf8'));
    // A table of app the test owns; the repeatable step of the runner publishes it.
    await db.query(
      'CREATE TABLE IF NOT EXISTS app.cdc_probe (id uuid PRIMARY KEY, marker text NOT NULL)',
    );
    await migrate(url, MIGRATIONS_DIR);

    nats = await NatsLite.connect(env.NATS_URL ?? 'nats://127.0.0.1:4222');
    try {
      await nats.request(`$JS.API.STREAM.INFO.${CDC_STREAM}`);
    } catch (error) {
      if (!(error instanceof JetStreamApiError)) throw error;
      await nats.request(`$JS.API.STREAM.CREATE.${CDC_STREAM}`, stream(CDC_STREAM, `${PREFIX}.>`));
      createdCdc = true;
    }
    await nats.request(`$JS.API.STREAM.DELETE.${OUTBOX_STREAM}`).catch(() => undefined);
    await nats.request(
      `$JS.API.STREAM.CREATE.${OUTBOX_STREAM}`,
      stream(OUTBOX_STREAM, OUTBOX_SUBJECTS),
    );

    compose(['up', '-d', '--wait', '--force-recreate', 'debezium']);
  });

  after(async () => {
    compose(['rm', '--stop', '--force', 'debezium']);
    await nats?.request(`$JS.API.STREAM.DELETE.${OUTBOX_STREAM}`).catch(() => undefined);
    if (createdCdc)
      await nats?.request(`$JS.API.STREAM.DELETE.${CDC_STREAM}`).catch(() => undefined);
    nats?.close();
    // An inactive slot keeps WAL without a limit; the next run creates it again.
    await db.query('DROP TABLE IF EXISTS app.cdc_probe');
    await db.query('DELETE FROM debezium.debezium_offsets');
    await db.query(
      'SELECT pg_drop_replication_slot(slot_name) FROM pg_replication_slots WHERE slot_name = $1',
      [slot],
    );
    await db.end();
  });

  void it('delivers an outbox row to its stream under the subject of the row, the event id as Nats-Msg-Id', async () => {
    const eventId = randomUUID();
    const marker = randomUUID();
    await db.query(
      `INSERT INTO app.deo (event_id, aggregate_type, aggregate_id, subject, version, schema_version, payload,
         occurred_at, correlation_id)
       VALUES ($1, 'CDCTEST', $2, 'CDCTEST.CREATED.PROBE', 1, 1, $3, now(), $4)`,
      [eventId, randomUUID(), JSON.stringify({ marker }), randomUUID()],
    );

    const message = await eventually('the outbox row in its stream', async () => {
      const last = await nats.lastMessage(OUTBOX_STREAM, 'CDCTEST.CREATED.PROBE');
      return last?.data.includes(marker) ? last : undefined;
    });

    assert.deepEqual(JSON.parse(message.data), { marker });
    // Debezium Server writes headers as JSON only, so the id arrives as a JSON string (runbook bfdb-postgres.md).
    assert.equal(message.headers['Nats-Msg-Id'], JSON.stringify(eventId));
  });

  void it('delivers a change of another published table to the CDC stream as <prefix>.<schema>.<table>', async () => {
    const marker = randomUUID();
    await db.query('INSERT INTO app.cdc_probe (id, marker) VALUES ($1, $2)', [
      randomUUID(),
      marker,
    ]);

    const message = await eventually('the probe row in the CDC stream', async () => {
      const last = await nats.lastMessage(CDC_STREAM, `${PREFIX}.app.cdc_probe`);
      return last?.data.includes(marker) ? last : undefined;
    });

    assert.equal(message.subject, `${PREFIX}.app.cdc_probe`);
  });

  void it('keeps outbox rows out of the CDC stream', async () => {
    assert.equal(await nats.lastMessage(CDC_STREAM, `${PREFIX}.app.deo`), undefined);
  });
});

function stream(name: string, subjects: string) {
  return {
    name,
    subjects: [subjects],
    storage: 'file',
    retention: 'limits',
    discard: 'old',
    max_age: 3_600_000_000_000,
    duplicate_window: 120_000_000_000,
    num_replicas: 1,
  };
}
