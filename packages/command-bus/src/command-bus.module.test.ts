import 'reflect-metadata';
import { Global, Inject, Injectable, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import {
  Command,
  Query,
  err,
  ok,
  type CommandHandler,
  type CommandMetadata,
  type DomainEvent,
  type DomainEventHandler,
  type QueryHandler,
  type Result,
} from '@bf/kernel';
import {
  FixedClock,
  InMemoryDomainEventRecorder,
  InMemoryTransactionManager,
  SequentialIdGenerator,
} from '@bf/kernel/testing';
import { REQUEST_CONTEXT } from '@bf/logging';
import { CommandBusModule } from './command-bus.module.js';
import {
  CLOCK,
  DOMAIN_EVENT_RECORDER,
  ID_GENERATOR,
  TRANSACTION_MANAGER,
} from './command-bus.tokens.js';
import { CommandBus, QueryBus } from './infrastructure/command-bus.js';
import { CommandMetadataFactory } from './infrastructure/command-metadata.factory.js';
import {
  CommandHandlerFor,
  OnDomainEvent,
  QueryHandlerFor,
} from './infrastructure/handler.decorators.js';

class Place extends Command {
  constructor(
    metadata: CommandMetadata,
    readonly outcome: 'ok' | 'err' | 'throw',
  ) {
    super(metadata);
  }
}

class Unhandled extends Command {
  constructor(metadata: CommandMetadata) {
    super(metadata);
  }
}

class Count extends Query {}

const placed = (name: string) => ({
  aggregateType: 'ORDER',
  aggregateId: '00000000-0000-4000-8000-0000000000aa',
  lifecycle: 'UPDATED' as const,
  name,
  version: 1,
  schemaVersion: 1,
  payload: {},
});

@Injectable()
@CommandHandlerFor(Place)
class PlaceHandler implements CommandHandler<Place, void, 'REFUSED'> {
  constructor(
    @Inject(DOMAIN_EVENT_RECORDER) private readonly recorder: InMemoryDomainEventRecorder,
  ) {}

  execute(command: Place): Promise<Result<void, 'REFUSED'>> {
    this.recorder.record([placed('PLACED')]);
    if (command.outcome === 'throw') return Promise.reject(new Error('boom'));
    return Promise.resolve(command.outcome === 'ok' ? ok(undefined) : err('REFUSED'));
  }
}

@Injectable()
@OnDomainEvent('ORDER', 'PLACED')
class OnPlaced implements DomainEventHandler {
  readonly seen: DomainEvent[] = [];

  constructor(
    @Inject(DOMAIN_EVENT_RECORDER) private readonly recorder: InMemoryDomainEventRecorder,
  ) {}

  handle(event: DomainEvent): Promise<void> {
    this.seen.push(event);
    this.recorder.record([placed('NOTIFIED')]);
    return Promise.resolve();
  }
}

@Injectable()
@OnDomainEvent('ORDER', 'NOTIFIED')
class OnNotified implements DomainEventHandler {
  readonly seen: DomainEvent[] = [];

  handle(event: DomainEvent): Promise<void> {
    this.seen.push(event);
    return Promise.resolve();
  }
}

@Injectable()
@QueryHandlerFor(Count)
class CountHandler implements QueryHandler<Count, number> {
  execute(): Promise<Result<number, never>> {
    return Promise.resolve(ok(3));
  }
}

class Broken extends Command {
  constructor(metadata: CommandMetadata) {
    super(metadata);
  }
}

@Injectable()
@CommandHandlerFor(Broken)
class NotAResultHandler implements CommandHandler<Broken> {
  execute(): Promise<Result<void, never>> {
    return Promise.resolve(undefined as unknown as Result<void, never>);
  }
}

async function setup(correlationId: string | null = '00000000-0000-4000-8000-0000000000c0') {
  const ids = new SequentialIdGenerator();
  const clock = new FixedClock();
  const recorder = new InMemoryDomainEventRecorder(ids, clock);
  const transactions = new InMemoryTransactionManager(recorder);

  // Stands in for DatabaseModule and LoggingModule, which ShellModule provides in a backend.
  @Global()
  @Module({
    providers: [
      { provide: TRANSACTION_MANAGER, useValue: transactions },
      { provide: DOMAIN_EVENT_RECORDER, useValue: recorder },
      { provide: REQUEST_CONTEXT, useValue: { correlationId, actorId: null, actorSource: null } },
    ],
    exports: [TRANSACTION_MANAGER, DOMAIN_EVENT_RECORDER, REQUEST_CONTEXT],
  })
  class PortsModule {}

  const moduleRef = await Test.createTestingModule({
    imports: [PortsModule, CommandBusModule],
    providers: [PlaceHandler, OnPlaced, OnNotified, CountHandler, NotAResultHandler],
  })
    .overrideProvider(CLOCK)
    .useValue(clock)
    .overrideProvider(ID_GENERATOR)
    .useValue(ids)
    .compile();
  await moduleRef.init();
  const metadata = moduleRef.get(CommandMetadataFactory);
  return {
    bus: moduleRef.get(CommandBus),
    queries: moduleRef.get(QueryBus),
    metadata,
    recorder,
    transactions,
    onPlaced: moduleRef.get(OnPlaced),
    onNotified: moduleRef.get(OnNotified),
    place: (outcome: Place['outcome']) => new Place(metadata.create(), outcome),
  };
}

describe('CommandBusModule', () => {
  it('runs a command in one transaction with its reactions, round after round, then commits', async () => {
    const t = await setup();
    const result = await t.bus.execute<void, 'REFUSED'>(t.place('ok'));

    expect(result.isOk()).toBe(true);
    expect(t.onPlaced.seen.map((e) => e.subject)).toEqual(['ORDER.UPDATED.PLACED']);
    expect(t.onNotified.seen.map((e) => e.subject)).toEqual(['ORDER.UPDATED.NOTIFIED']);
    expect(t.recorder.committed.map((e) => e.name)).toEqual(['PLACED', 'NOTIFIED']);
    expect(t.transactions.commits).toBe(1);
  });

  it('returns an err result, rolls back and runs no reaction', async () => {
    const t = await setup();
    const result = await t.bus.execute<void, 'REFUSED'>(t.place('err'));

    expect(result.isErr() && result.error).toBe('REFUSED');
    expect(t.onPlaced.seen).toEqual([]);
    expect(t.recorder.committed).toEqual([]);
    expect(t.transactions.rollbacks).toBe(1);
  });

  it('rolls back and rethrows an exception of the handler', async () => {
    const t = await setup();
    await expect(t.bus.execute(t.place('throw'))).rejects.toThrow('boom');
    expect(t.recorder.committed).toEqual([]);
  });

  it('refuses a command without a handler', async () => {
    const t = await setup();
    await expect(t.bus.execute(new Unhandled(t.metadata.create()))).rejects.toThrow(/no handler/);
  });

  it('sends a query to its handler outside any transaction (APP-10)', async () => {
    const t = await setup();
    const result = await t.queries.execute<number>(new Count());

    expect(result.isOk() && result.value).toBe(3);
    expect(t.transactions.commits + t.transactions.rollbacks).toBe(0);
  });

  it('builds command metadata from the request: its correlation id, a new command id, the clock (APP-6)', async () => {
    const t = await setup();
    const metadata = t.metadata.create({ userId: '00000000-0000-4000-8000-0000000000ee' });

    expect(metadata).toEqual({
      commandId: '00000000-0000-4000-8000-000000000001',
      correlationId: '00000000-0000-4000-8000-0000000000c0',
      causationId: null,
      userId: '00000000-0000-4000-8000-0000000000ee',
      timestamp: new Date('2026-01-01T00:00:00.000Z'),
    });
  });

  it('refuses a handler result that is neither ok nor err, naming the handler, and rolls back', async () => {
    const t = await setup();
    await expect(t.bus.execute(new Broken(t.metadata.create()))).rejects.toThrow(
      /NotAResultHandler returned something that is neither ok nor err/,
    );
    expect(t.transactions.rollbacks).toBe(1);
  });

  it('refuses a userId that is not a UUID: the outbox column is uuid', async () => {
    const t = await setup();
    expect(() => t.metadata.create({ userId: 'auth0|123' })).toThrow(/userId must be a UUID/);
  });

  it('opens a new correlation id outside a request', async () => {
    const t = await setup(null);
    const metadata = t.metadata.create();

    expect(metadata.correlationId).not.toBe(metadata.commandId);
    expect(metadata.correlationId).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe('two handlers for one command', () => {
  it('fails at startup (APP-3)', async () => {
    @Injectable()
    @CommandHandlerFor(Place)
    class SecondPlaceHandler implements CommandHandler<Place> {
      execute(): Promise<Result<void, never>> {
        return Promise.resolve(ok(undefined));
      }
    }

    @Global()
    @Module({
      providers: [
        { provide: TRANSACTION_MANAGER, useValue: new InMemoryTransactionManager() },
        { provide: DOMAIN_EVENT_RECORDER, useValue: {} },
        { provide: REQUEST_CONTEXT, useValue: {} },
      ],
      exports: [TRANSACTION_MANAGER, DOMAIN_EVENT_RECORDER, REQUEST_CONTEXT],
    })
    class PortsModule {}

    const moduleRef = await Test.createTestingModule({
      imports: [PortsModule, CommandBusModule],
      providers: [
        CountHandler,
        SecondPlaceHandler,
        { provide: 'first', useClass: SecondPlaceHandler },
      ],
    }).compile();
    await expect(moduleRef.init()).rejects.toThrow(/two handlers/);
  });
});

describe('the Clock and IdGenerator ports', () => {
  it('are bound to the system clock and random UUIDs by the module (DEP-6)', async () => {
    @Global()
    @Module({
      providers: [
        { provide: TRANSACTION_MANAGER, useValue: new InMemoryTransactionManager() },
        { provide: DOMAIN_EVENT_RECORDER, useValue: {} },
        { provide: REQUEST_CONTEXT, useValue: { correlationId: null } },
      ],
      exports: [TRANSACTION_MANAGER, DOMAIN_EVENT_RECORDER, REQUEST_CONTEXT],
    })
    class PortsModule {}

    const moduleRef = await Test.createTestingModule({
      imports: [PortsModule, CommandBusModule],
    }).compile();
    const ids = moduleRef.get<{ next(): string }>(ID_GENERATOR);
    const clock = moduleRef.get<{ now(): Date }>(CLOCK);

    expect(ids.next()).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(Math.abs(clock.now().getTime() - Date.now())).toBeLessThan(5000);
  });
});
