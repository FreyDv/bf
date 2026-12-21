import { eq, sql } from 'drizzle-orm';
import { PgDialect, alias, integer, pgTable, text } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { Op, defineFilter, relation, str, type FilterOf } from '../core/index.js';
import type { userFilter } from '../core/fixtures.js';
import { SCHEMA, userBinding, users } from '../../test/schema.js';
import { TREE_SCHEMA, categoryBinding } from '../../test/tree.js';
import { type SortBinding, compile, compileSort, defineBinding, related } from './index.js';

type UserFilter = FilterOf<typeof userFilter>;

const render = (filter: UserFilter, options?: Parameters<typeof compile>[2]) =>
  new PgDialect().sqlToQuery(compile(userBinding, filter, options));

const u = (column: string) => `"${SCHEMA}"."users"."${column}"`;
const o = (column: string) => `"${SCHEMA}"."orders"."${column}"`;

describe('compile: operators', () => {
  it('writes a comparison with the value as a parameter', () => {
    expect(render({ age: { operator: 'gte', value: 18 } })).toMatchObject({
      sql: `((${u('age')} >= $1))`,
      params: [18],
    });
  });

  it('writes in, nin, between and nbetween', () => {
    expect(render({ age: { operator: 'in', value: [1, 2] } }).sql).toBe(
      `((${u('age')} in ($1, $2)))`,
    );
    expect(render({ age: { operator: 'nin', value: [1, 2] } }).sql).toBe(
      `((${u('age')} not in ($1, $2)))`,
    );
    expect(render({ age: { operator: 'between', value: [1, 5] } })).toMatchObject({
      sql: `((${u('age')} between $1 and $2))`,
      params: [1, 5],
    });
    expect(render({ age: { operator: 'nbetween', value: [1, 5] } }).sql).toBe(
      `((${u('age')} not between $1 and $2))`,
    );
  });

  it('writes isnull and nisnull without a parameter', () => {
    expect(render({ middleName: { operator: 'isnull' } })).toMatchObject({
      sql: `((${u('middle_name')} is null))`,
      params: [],
    });
    expect(render({ middleName: { operator: 'nisnull' } }).sql).toBe(
      `((${u('middle_name')} is not null))`,
    );
  });

  it('keeps a value out of the text, whatever it holds', () => {
    const attack = `x'); drop table users; --`;
    const query = render({ name: { operator: 'eq', value: attack } });
    expect(query.sql).not.toContain('drop');
    expect(query.params).toEqual([attack]);
  });

  it('turns an empty list into a condition that agrees with NULL and NOT', () => {
    expect(render({ age: { operator: 'in', value: [] } }).sql).toContain(
      `case when ${u('age')} is null then null else false end`,
    );
    expect(render({ age: { operator: 'nin', value: [] } }).sql).toContain(
      `case when ${u('age')} is null then null else true end`,
    );
  });
});

describe('compile: contains (QRY-21)', () => {
  const contains = (value: string) => ({ operator: 'contains', value }) as const;

  it('writes ilike with an escape character and the whole pattern as one parameter', () => {
    expect(render({ sname: contains('Ann') })).toMatchObject({
      sql: `((${u('sname')} ilike $1 escape '\\'))`,
      params: ['%Ann%'],
    });
  });

  it('escapes %, _ and the escape character itself, so the value is a literal', () => {
    expect(render({ sname: contains('50%_off\\') }).params).toEqual(['%50\\%\\_off\\\\%']);
    expect(render({ sname: contains('%') }).params).toEqual(['%\\%%']);
  });

  it('keeps a value out of the text, whatever it holds', () => {
    const query = render({ sname: contains(`'); drop table users; --`) });
    expect(query.sql).not.toContain('drop');
  });

  it('works inside a relation and under NOT', () => {
    const inRelation = render({ group: { title: contains('g') } });
    expect(inRelation.sql).toMatch(
      /^\(exists \(select 1 from .* and \(\(".*"\."groups"\."title" ilike \$1 escape '\\'\)\)\)\)$/,
    );
    expect(inRelation.params).toEqual(['%g%']);
    expect(render({ NOT: { sname: contains('a') } }).sql).toBe(
      `(not ((${u('sname')} ilike $1 escape '\\')))`,
    );
  });

  it('rejects what toZod would have rejected', () => {
    for (const value of ['', 'x'.repeat(201), 1, ['a']]) {
      expect(
        () => render({ sname: { operator: 'contains', value } } as never),
        String(value),
      ).toThrow(TypeError);
    }
    expect(() => render({ name: contains('a') } as never)).toThrow(/not allowed here/);
    expect(() => render({ sname: contains('x'.repeat(200)) })).not.toThrow();
  });
});

describe('compile: logic', () => {
  it('combines the keys of a node with and, and nests AND, OR and NOT', () => {
    const query = render({
      age: { operator: 'eq', value: 1 },
      OR: [
        { name: { operator: 'eq', value: 'a' } },
        { NOT: { name: { operator: 'eq', value: 'b' } } },
      ],
    });
    expect(query.sql).toBe(
      `((${u('age')} = $1) and (((${u('name')} = $2)) or (not ((${u('name')} = $3)))))`,
    );
    expect(query.params).toEqual([1, 'a', 'b']);
  });
});

describe('compile: relations (QRY-11, QRY-13)', () => {
  const orderOn = `("${SCHEMA}"."orders"."user_id" = "${SCHEMA}"."users"."id")`;

  it('writes some as exists, none as not exists, one-to-one as exists', () => {
    const paid = { paid: { operator: 'eq', value: true } } as const;
    expect(render({ orders: { some: paid } }).sql).toBe(
      `(exists (select 1 from "${SCHEMA}"."orders" where ${orderOn} and ((${o('paid')} = $1))))`,
    );
    expect(render({ orders: { none: paid } }).sql).toBe(
      `(not exists (select 1 from "${SCHEMA}"."orders" where ${orderOn} and ((${o('paid')} = $1))))`,
    );
    expect(render({ group: { title: { operator: 'eq', value: 'g' } } }).sql).toMatch(
      /^\(exists \(select 1 from ".*"."groups" where /,
    );
  });

  it('writes every as not exists of the rows where the condition is not true', () => {
    expect(render({ orders: { every: { paid: { operator: 'eq', value: true } } } }).sql).toBe(
      `(not exists (select 1 from "${SCHEMA}"."orders" where ${orderOn} and ((${o('paid')} = $1)) is not true))`,
    );
  });

  it('writes NOT over a relation as not exists', () => {
    expect(
      render({ NOT: { orders: { some: { paid: { operator: 'eq', value: true } } } } }).sql,
    ).toMatch(/^\(not \(exists \(select 1 /);
  });
});

describe('compile: a filter that does not fit', () => {
  it('rejects what a hand-built filter may get wrong, before any SQL', () => {
    const bad: Array<[string, unknown]> = [
      ['an empty node', {}],
      ['an unknown field', { nope: { operator: 'eq', value: 1 } }],
      ['a prototype key', JSON.parse('{"constructor": {"operator": "eq", "value": 1}}')],
      ['an operator the field does not allow', { name: { operator: 'gt', value: 'a' } }],
      ['a value of another kind', { age: { operator: 'eq', value: '1' } }],
      ['a value of oneOf outside the list', { status: { operator: 'eq', value: 'cancelled' } }],
      ['a value on isnull', { middleName: { operator: 'isnull', value: 1 } }],
      ['a pair of three', { age: { operator: 'between', value: [1, 2, 3] } }],
      ['an empty AND', { AND: [] }],
      [
        'a relation with two quantifiers',
        {
          orders: {
            some: { paid: { operator: 'eq', value: true } },
            none: { paid: { operator: 'eq', value: true } },
          },
        },
      ],
      ['a relation with none', { orders: {} }],
    ];
    for (const [label, filter] of bad) {
      expect(() => render(filter as UserFilter), label).toThrow(TypeError);
    }
  });
});

describe('compile: an aliased table (ADR-014)', () => {
  const c = TREE_SCHEMA;

  it('writes the table of the schema and then the alias, and the columns with the alias', () => {
    expect(
      new PgDialect().sqlToQuery(
        compile(categoryBinding, { parent: { name: { operator: 'eq', value: 'A' } } }),
      ),
    ).toMatchObject({
      sql:
        `(exists (select 1 from "${c}"."categories" "parent" ` +
        `where ("parent"."id" = "${c}"."categories"."parent_id") and (("parent"."name" = $1))))`,
      params: ['A'],
    });
  });

  it('keeps the aliases apart on two levels of one path', () => {
    const { sql: text } = new PgDialect().sqlToQuery(
      compile(categoryBinding, { parent: { parent: { name: { operator: 'eq', value: 'A' } } } }),
    );
    expect(text).toBe(
      `(exists (select 1 from "${c}"."categories" "parent" ` +
        `where ("parent"."id" = "${c}"."categories"."parent_id") and ` +
        `(exists (select 1 from "${c}"."categories" "grandparent" ` +
        `where ("grandparent"."id" = "parent"."parent_id") and (("grandparent"."name" = $1))))))`,
    );
  });

  it('every over an aliased relation is NOT EXISTS (... IS NOT TRUE)', () => {
    const { sql: text } = new PgDialect().sqlToQuery(
      compile(categoryBinding, { children: { every: { name: { operator: 'neq', value: 'B' } } } }),
    );
    expect(text).toBe(
      `(not exists (select 1 from "${c}"."categories" "child" ` +
        `where ("child"."parent_id" = "${c}"."categories"."id") and (("child"."name" <> $1)) is not true))`,
    );
  });

  it('writes the bare table name when the table has no schema', () => {
    const items = pgTable('items', {
      id: integer('id').primaryKey(),
      name: text('name'),
      parentId: integer('parent_id'),
    });
    const parent = alias(items, 'p');
    const parentSpec = defineFilter({ name: str(Op.String) });
    const itemSpec = defineFilter({ parent: relation.one(parentSpec) });
    const binding = defineBinding(itemSpec, {
      parent: related(
        parent,
        eq(parent.id, items.parentId),
        defineBinding(parentSpec, { name: parent.name }),
      ),
    });
    expect(
      new PgDialect().sqlToQuery(
        compile(binding, { parent: { name: { operator: 'eq', value: 'x' } } }),
      ).sql,
    ).toBe(
      `(exists (select 1 from "items" "p" where ("p"."id" = "items"."parent_id") and (("p"."name" = $1))))`,
    );
  });

  it('renders a table that is not an alias as before', () => {
    expect(render({ orders: { some: { paid: { operator: 'eq', value: true } } } }).sql).toContain(
      `from ${`"${SCHEMA}"."orders"`} where`,
    );
  });
});

describe('compile: limits (QRY-16)', () => {
  const nested = (depth: number): UserFilter => {
    let node: UserFilter = { age: { operator: 'eq', value: 1 } };
    for (let i = 0; i < depth; i += 1) node = { NOT: node };
    return node;
  };

  it('accepts the default and refuses one level more', () => {
    expect(() => render(nested(5))).not.toThrow();
    expect(() => render(nested(6))).toThrow(RangeError);
  });

  it('refuses a list longer than the limit, and a tighter limit of the query', () => {
    const list = Array.from({ length: 1001 }, (_, index) => index);
    expect(() => render({ age: { operator: 'in', value: list } })).toThrow(RangeError);
    expect(() => render(nested(3), { limits: { maxLogicalDepth: 2 } })).toThrow(RangeError);
  });

  it('never loosens a limit', () => {
    expect(() => render(nested(1), { limits: { maxLogicalDepth: 6 } })).toThrow(RangeError);
  });
});

describe('compileSort (QRY-23, QRY-24)', () => {
  const binding = { columns: { name: users.name, age: users.age }, primaryKey: users.id };
  const order = (sort?: Parameters<typeof compileSort<'name' | 'age'>>[1]) =>
    new PgDialect().sqlToQuery(sql.join(compileSort(binding, sort), sql`, `));

  it('orders by the primary key alone without sort', () => {
    expect(order().sql).toBe(`${u('id')} asc`);
    expect(order([]).sql).toBe(`${u('id')} asc`);
  });

  it('puts NULL last in both directions and the primary key asc last', () => {
    expect(
      order([
        { field: 'age', direction: 'desc' },
        { field: 'name', direction: 'asc' },
      ]),
    ).toMatchObject({
      sql: `${u('age')} desc nulls last, ${u('name')} asc nulls last, ${u('id')} asc`,
      params: [],
    });
  });

  it('does not compile a field outside the binding, and refuses it at runtime too', () => {
    // @ts-expect-error `sname` is filterable, not sortable
    expect(() => order([{ field: 'sname', direction: 'asc' }])).toThrow(TypeError);
    expect(() => order([{ field: 'toString', direction: 'asc' }] as never)).toThrow(TypeError);
    // @ts-expect-error the direction is asc or desc
    expect(() => order([{ field: 'name', direction: 'up' }])).toThrow(TypeError);
  });

  it('refuses more than three keys', () => {
    const four = Array.from({ length: 4 }, () => ({ field: 'age', direction: 'asc' }) as const);
    expect(() => order(four)).toThrow(RangeError);
  });

  it('does not compile a binding that misses a sortable column', () => {
    const missing: SortBinding<'name' | 'age'> = {
      // @ts-expect-error `age` is sortable but has no column
      columns: { name: users.name },
      primaryKey: users.id,
    };
    expect(missing).toBeDefined();
  });
});

describe('QRY-15: no raw SQL', () => {
  // `sql.identifier` is used for the names of an aliased table only, and they come from the binding (ADR-014).
  it('does not use sql.raw in the entry', () => {
    const dir = join(import.meta.dirname);
    const sources = readdirSync(dir).filter(
      (name) => name.endsWith('.ts') && !name.endsWith('.test.ts'),
    );
    expect(sources.length).toBeGreaterThan(0);
    for (const name of sources) {
      // comments may name what is forbidden
      const text = readFileSync(join(dir, name), 'utf8').replace(/^\s*(\/\/|\*|\/\*).*$/gm, '');
      expect(text, name).not.toMatch(/\.raw\(|\bsql\.raw\b/);
    }
  });
});
