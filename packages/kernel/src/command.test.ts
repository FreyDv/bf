import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  Command,
  Query,
  type AnyQuery,
  type CommandHandler,
  type CommandMetadata,
  type Result,
  type ResultOf,
} from './index.js';

class Rename extends Command<{ version: number }, 'TAKEN'> {
  constructor(metadata: CommandMetadata) {
    super(metadata);
  }
}

class Count extends Query<number> {}

const metadata: CommandMetadata = {
  commandId: '00000000-0000-4000-8000-000000000001',
  correlationId: '00000000-0000-4000-8000-000000000001',
  causationId: null,
  userId: null,
  timestamp: new Date('2026-01-01T00:00:00.000Z'),
};

describe('the result type of a command and a query', () => {
  it('is the one the class declares, and a query without refusals has none', () => {
    expectTypeOf<ResultOf<Rename>>().toEqualTypeOf<Result<{ version: number }, 'TAKEN'>>();
    expectTypeOf<ResultOf<Count>>().toEqualTypeOf<Result<number, never>>();
  });

  it('binds the handler: another value or an undeclared refusal does not compile', () => {
    type Handler<T, E> = { execute(command: Rename): Promise<Result<T, E>> };
    expectTypeOf<Handler<{ version: number }, 'TAKEN'>>().toExtend<CommandHandler<Rename>>();
    expectTypeOf<Handler<{ version: number }, never>>().toExtend<CommandHandler<Rename>>();
    expectTypeOf<Handler<{ version: string }, 'TAKEN'>>().not.toExtend<CommandHandler<Rename>>();
    expectTypeOf<Handler<{ version: number }, 'OTHER'>>().not.toExtend<CommandHandler<Rename>>();
  });

  it('does not let a command pass for a query: it would run outside a transaction (APP-10)', () => {
    expectTypeOf<Rename>().not.toExtend<AnyQuery>();
  });

  it('exists only for the compiler: an instance carries no extra key', () => {
    expect(Reflect.ownKeys(new Rename(metadata))).toEqual(['metadata']);
    expect(Reflect.ownKeys(new Count())).toEqual([]);
  });
});
