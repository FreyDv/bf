import type { AnyCommand, CommandMetadata, Result } from '@bf/kernel';
import {
  FixedClock,
  InMemoryDomainEventRecorder,
  InMemoryTransactionManager,
  SequentialIdGenerator,
} from '@bf/kernel/testing';
import { InMemoryAccessLog } from './ports/access-log.in-memory.js';
import { InMemoryCustomerRepository } from './ports/customer.repository.in-memory.js';
import { InMemoryEmailBlocklist } from './ports/email-blocklist.in-memory.js';

/**
 * Every port of the customer module as an in-memory double, and `run`, which executes a handler in a transaction the
 * way the command bus does (TST-4, TST-5): the use-case tests of the three slices share it.
 */
export function inMemoryCustomerPorts(now = new Date('2026-12-06T12:00:00.000Z')) {
  const clock = new FixedClock(now);
  const ids = new SequentialIdGenerator();
  const recorder = new InMemoryDomainEventRecorder(new SequentialIdGenerator(), clock);
  const transactions = new InMemoryTransactionManager(recorder);
  const customers = new InMemoryCustomerRepository(recorder);
  const blocklist = new InMemoryEmailBlocklist();
  const accessLog = new InMemoryAccessLog();
  let commands = 0;

  const metadata = (): CommandMetadata => {
    commands += 1;
    const id = `00000000-0000-4000-9000-${commands.toString(16).padStart(12, '0')}`;
    return {
      commandId: id,
      correlationId: id,
      causationId: null,
      userId: null,
      timestamp: clock.now(),
    };
  };

  /** Runs `handler` like the bus: in one transaction, committed on ok, rolled back on err. */
  const run = <C extends AnyCommand, E>(
    handler: { execute(command: C): Promise<Result<void, E>> },
    command: C,
  ): Promise<Result<void, E>> =>
    transactions.execute(() => handler.execute(command), command.metadata);

  return { clock, ids, recorder, transactions, customers, blocklist, accessLog, metadata, run };
}
