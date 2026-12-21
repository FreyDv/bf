// Substring search, sorting and pages on a real Postgres (QRY-21, QRY-23..25): the escaping of `contains`, NULL under
// it (QRY-14), and an order that is total, so pages taken one after another neither overlap nor skip a row.
import { eq } from 'drizzle-orm';
import { integer, pgSchema, text } from 'drizzle-orm/pg-core';
import { drizzle } from 'drizzle-orm/node-postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type TestDatabase, openTestSchema } from '@bf/test-db';
import { Op, type FilterOf, type SortOf, defineFilter, relation, str } from '../src/core/index.js';
import { compile, compileSort, defineBinding, related } from '../src/drizzle/index.js';
import { pageSchema } from '../src/zod/index.js';
import { newSchemaName } from './schema-name.js';

const SCHEMA = newSchemaName();
const schema = pgSchema(SCHEMA);

const notes = schema.table('notes', {
  id: integer('id').primaryKey(),
  title: text('title'),
  rank: integer('rank'),
});

const tags = schema.table('tags', {
  id: integer('id').primaryKey(),
  noteId: integer('note_id')
    .notNull()
    .references(() => notes.id),
  label: text('label'),
});

const ddl = [
  `create table ${SCHEMA}.notes (id integer primary key, title text, rank integer)`,
  `create table ${SCHEMA}.tags (
     id integer primary key, note_id integer not null references ${SCHEMA}.notes (id), label text)`,
  `create index on ${SCHEMA}.tags (note_id)`,
];

const tagFilter = defineFilter({ label: str(Op.Text) });
const noteFilter = defineFilter({
  title: str(Op.String, Op.Text, Op.isnull),
  tags: relation.many(tagFilter),
});

const noteBinding = defineBinding(noteFilter, {
  title: notes.title,
  tags: related(tags, eq(tags.noteId, notes.id), defineBinding(tagFilter, { label: tags.label })),
});

const noteSort = { columns: { title: notes.title, rank: notes.rank }, primaryKey: notes.id };

// Each title holds one character that LIKE would read as a pattern, next to one that only looks like it.
const rows = [
  { id: 1, title: 'Summer SALE 50% off', rank: 2 },
  { id: 2, title: 'sale_2026', rank: null },
  { id: 3, title: 'C:\\temp\\file', rank: 1 },
  { id: 4, title: null, rank: 2 },
  { id: 5, title: 'wholesale', rank: null },
  { id: 6, title: 'top 500 items', rank: 1 },
];

let database: TestDatabase;
let db: ReturnType<typeof drizzle>;

beforeAll(async () => {
  database = await openTestSchema({ schema: SCHEMA, ddl });
  db = drizzle(database.pool);
  await db.insert(notes).values(rows);
  await db.insert(tags).values([
    { id: 1, noteId: 1, label: 'Promo' },
    { id: 2, noteId: 3, label: null },
    { id: 3, noteId: 6, label: 'promotion' },
  ]);
});

afterAll(async () => {
  await database?.close();
});

const find = async (filter: FilterOf<typeof noteFilter>): Promise<number[]> => {
  const found = await db
    .select({ id: notes.id })
    .from(notes)
    .where(compile(noteBinding, filter))
    .orderBy(notes.id);
  return found.map((row) => row.id);
};

const contains = (value: string) => ({ operator: 'contains', value }) as const;

describe('contains (QRY-21)', () => {
  it('finds a substring without regard to case', async () => {
    expect(await find({ title: contains('sale') })).toEqual([1, 2, 5]);
    expect(await find({ title: contains('SaLe') })).toEqual([1, 2, 5]);
  });

  it('reads %, _ and \\ as themselves, not as a pattern', async () => {
    expect(await find({ title: contains('50%') })).toEqual([1]);
    expect(await find({ title: contains('%') })).toEqual([1]);
    expect(await find({ title: contains('_') })).toEqual([2]);
    expect(await find({ title: contains('\\') })).toEqual([3]);
    expect(await find({ title: contains('\\t') })).toEqual([3]);
  });

  it('skips rows with NULL, under NOT too (QRY-14)', async () => {
    expect(await find({ NOT: { title: contains('sale') } })).toEqual([3, 6]);
    expect(
      await find({ OR: [{ NOT: { title: contains('sale') } }, { title: { operator: 'isnull' } }] }),
    ).toEqual([3, 4, 6]);
  });

  it('searches inside a relation as EXISTS', async () => {
    expect(await find({ tags: { some: { label: contains('PROMO') } } })).toEqual([1, 6]);
    expect(await find({ tags: { every: { label: contains('promo') } } })).toEqual([1, 2, 4, 5, 6]);
  });

  it('a value that looks like SQL matches nothing and breaks nothing', async () => {
    expect(await find({ title: contains(`' or '1'='1`) })).toEqual([]);
    const { rows: count } = await database.pool.query<{ n: number }>(
      `select count(*)::int as n from ${SCHEMA}.notes`,
    );
    expect(count[0]?.n).toBe(rows.length);
  });
});

describe('sort and page (QRY-23..25)', () => {
  const list = async (sort?: SortOf<'title' | 'rank'>, page = pageSchema().parse({})) => {
    const found = await db
      .select({ id: notes.id })
      .from(notes)
      .orderBy(...compileSort(noteSort, sort))
      .limit(page.limit)
      .offset(page.offset);
    return found.map((row) => row.id);
  };

  it('orders by the primary key without sort', async () => {
    expect(await list()).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('puts NULL last in both directions and breaks ties by the primary key (QRY-24)', async () => {
    expect(await list([{ field: 'rank', direction: 'asc' }])).toEqual([3, 6, 1, 4, 2, 5]);
    expect(await list([{ field: 'rank', direction: 'desc' }])).toEqual([1, 4, 3, 6, 2, 5]);
    expect(
      await list([
        { field: 'rank', direction: 'desc' },
        { field: 'title', direction: 'desc' },
      ]),
    ).toEqual([1, 4, 6, 3, 5, 2]);
  });

  it('takes pages that neither overlap nor skip a row', async () => {
    const sort: SortOf<'rank'> = [{ field: 'rank', direction: 'asc' }];
    const pages = [];
    for (const offset of [0, 2, 4]) {
      pages.push(...(await list(sort, pageSchema().parse({ limit: 2, offset }))));
    }
    expect(pages).toEqual(await list(sort));
  });
});
