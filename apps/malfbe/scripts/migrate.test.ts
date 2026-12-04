import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  nonTransactionStatements,
  plan,
  readMigrations,
  readRepeatable,
  sha256,
  splitStatements,
  type Migration,
  jsonLine,
} from './migrate.ts';

const migration = (name: string, sql: string): Migration => ({
  name,
  sql,
  sha256: sha256(sql),
  noTransaction: name.endsWith('.nTx.sql'),
});

function directory(files: Record<string, string>, tags: string[]): string {
  const dir = mkdtempSync(join(tmpdir(), 'migrate-'));
  mkdirSync(join(dir, 'meta'));
  writeFileSync(
    join(dir, 'meta/_journal.json'),
    JSON.stringify({ entries: tags.map((tag) => ({ tag })) }),
  );
  for (const [name, sql] of Object.entries(files)) {
    mkdirSync(join(dir, name, '..'), { recursive: true });
    writeFileSync(join(dir, name), sql);
  }
  return dir;
}

describe('readMigrations', () => {
  it('reads the files in journal order, not name order, and marks .nTx files', () => {
    const dir = directory({ '0001_b.sql': 'select 2;', '0000_a.nTx.sql': 'select 1;' }, [
      '0001_b',
      '0000_a.nTx',
    ]);
    const read = readMigrations(dir);
    expect(read.map((m) => [m.name, m.noTransaction])).toEqual([
      ['0001_b.sql', false],
      ['0000_a.nTx.sql', true],
    ]);
    expect(read[0]?.sha256).toBe(sha256('select 2;'));
  });

  it('reads nothing without a journal, and fails on a journal entry without its file', () => {
    expect(readMigrations(mkdtempSync(join(tmpdir(), 'migrate-')))).toEqual([]);
    expect(() => readMigrations(directory({}, ['0000_gone']))).toThrow(/0000_gone\.sql/);
  });

  it('reads repeatable/*.sql in name order', () => {
    const dir = directory(
      { 'repeatable/b.sql': 'b', 'repeatable/a.sql': 'a', 'repeatable/x.txt': 'x' },
      [],
    );
    expect(readRepeatable(dir).map((f) => f.name)).toEqual(['a.sql', 'b.sql']);
  });
});

describe('statements', () => {
  it('splits a plain file at the drizzle breakpoint only', () => {
    expect(splitStatements('a;\n--> statement-breakpoint\nb; c;\n')).toEqual(['a;', 'b; c;']);
  });

  it('counts the statements of a .nTx file without comments', () => {
    expect(
      nonTransactionStatements('-- x;\nCREATE INDEX CONCURRENTLY i ON t (x); /* y; */'),
    ).toHaveLength(1);
    expect(nonTransactionStatements('select 1; select 2;')).toHaveLength(2);
  });
});

describe('plan', () => {
  const a = migration('0000_a.sql', 'create table a (x int);');
  const b = migration('0001_b.sql', 'create table b (x int);');

  it('skips what the history has with the same hash and applies the rest', () => {
    const steps = plan([a, b], new Map([[a.name, a.sha256]]));
    expect(steps.map((s) => [s.kind, s.migration.name])).toEqual([
      ['skip', '0000_a.sql'],
      ['apply', '0001_b.sql'],
    ]);
  });

  it('refuses an applied file whose content changed, naming both hashes', () => {
    expect(() => plan([a], new Map([[a.name, 'f00']]))).toThrow(
      new RegExp(`0000_a\\.sql: applied with sha256 f00, the file now has ${a.sha256}`),
    );
  });

  it('refuses a .nTx file with two statements before anything runs', () => {
    const two = migration(
      '0002_i.nTx.sql',
      'CREATE INDEX CONCURRENTLY i ON a (x); CREATE INDEX CONCURRENTLY j ON a (x);',
    );
    expect(() => plan([a, two], new Map())).toThrow(
      /0002_i\.nTx\.sql: a \.nTx\.sql file holds exactly one statement/,
    );
  });
});

describe('jsonLine', () => {
  it("writes the runner's lines as pino-shaped JSON", () => {
    const line = jsonLine('info', 'applied 0001_x.sql', new Date(0));
    expect(JSON.parse(line)).toEqual({
      level: 30,
      time: 0,
      context: 'migrate',
      msg: 'applied 0001_x.sql',
    });
    expect(JSON.parse(jsonLine('error', 'boom', new Date(0)))).toMatchObject({ level: 50 });
  });
});
