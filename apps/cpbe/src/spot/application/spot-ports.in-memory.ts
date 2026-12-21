import type { AnyCommand, CommandMetadata, Result } from '@bf/kernel';
import {
  FixedClock,
  InMemoryDomainEventRecorder,
  InMemoryTransactionManager,
  SequentialIdGenerator,
} from '@bf/kernel/testing';
import { InMemorySpotPhotos } from './ports/spot-photos.in-memory.js';
import { InMemorySpotQrRenderer } from './ports/spot-qr.in-memory.js';
import { InMemorySpotRead } from './ports/spot-read.in-memory.js';
import { InMemorySpotRepository } from './ports/spot.repository.in-memory.js';
import { SpotActors } from './spot-actors.js';
import { SpotChange } from './spot-change.js';

export const ADMIN = '00000000-0000-4000-a000-00000000ad01';
export const OWNER = '00000000-0000-4000-a000-0000000000a1';
export const STRANGER = '00000000-0000-4000-a000-0000000000b2';

/**
 * Every port of the spot module as an in-memory double, the shared pipeline wired to them, and `run`, which executes a
 * handler in a transaction like the command bus (TST-4, TST-5). `adminId` is SPOT_ADMIN_CUSTOMER_ID; null means unset.
 */
export function inMemorySpotPorts(options: { adminId?: string | null } = {}) {
  const clock = new FixedClock(new Date('2026-12-20T12:00:00.000Z'));
  const ids = new SequentialIdGenerator();
  const recorder = new InMemoryDomainEventRecorder(new SequentialIdGenerator(), clock);
  const transactions = new InMemoryTransactionManager(recorder);
  const spots = new InMemorySpotRepository(recorder);
  const photos = new InMemorySpotPhotos();
  const qr = new InMemorySpotQrRenderer();
  const read = new InMemorySpotRead(() => [...spots.rows.values()]);
  const actors = new SpotActors(options.adminId === undefined ? ADMIN : options.adminId);
  const change = new SpotChange(spots, actors, clock);
  let commands = 0;

  const metadata = (userId: string): CommandMetadata => {
    commands += 1;
    const id = `00000000-0000-4000-9000-${commands.toString(16).padStart(12, '0')}`;
    return { commandId: id, correlationId: id, causationId: null, userId, timestamp: clock.now() };
  };

  /** Runs `handler` like the bus: in one transaction, committed on ok, rolled back on err. */
  const run = <C extends AnyCommand, T, E>(
    handler: { execute(command: C): Promise<Result<T, E>> },
    command: C,
  ): Promise<Result<T, E>> =>
    transactions.execute(() => handler.execute(command), command.metadata);

  return {
    clock,
    ids,
    recorder,
    transactions,
    spots,
    photos,
    qr,
    read,
    actors,
    change,
    metadata,
    run,
  };
}
