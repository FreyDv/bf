import type { DomainEventRecorder } from '@bf/kernel';
import { Spot, type SpotSnapshot } from '../../domain/spot.aggregate.js';
import type { SpotCreation, SpotCreationKey, SpotRepository } from './spot.repository.port.js';

const keyOf = (key: SpotCreationKey) => `${key.actorId}:${key.requestId}`;

/**
 * The in-memory double of SpotRepository (TST-5): snapshots and creation keys, so a test sees only what was
 * saved. A save with a stale version writes nothing, like the Drizzle UPDATE that matches no row. No locks: the double
 * runs one command at a time.
 */
export class InMemorySpotRepository implements SpotRepository {
  readonly rows = new Map<string, SpotSnapshot>();
  readonly creations = new Map<string, SpotCreation>();
  readonly locks: string[] = [];

  constructor(private readonly recorder: DomainEventRecorder) {}

  findById(id: string): Promise<Spot | null> {
    const row = this.rows.get(id);
    return Promise.resolve(row === undefined ? null : Spot.restore(row));
  }

  lockCreation(key: SpotCreationKey): Promise<void> {
    this.locks.push(keyOf(key));
    return Promise.resolve();
  }

  findCreation(key: SpotCreationKey): Promise<SpotCreation | null> {
    return Promise.resolve(this.creations.get(keyOf(key)) ?? null);
  }

  add(spot: Spot, key: SpotCreationKey): Promise<void> {
    if (this.rows.has(spot.id)) throw new Error(`spot ${spot.id} exists`);
    this.write(spot);
    this.creations.set(keyOf(key), { spotId: spot.id, ownerId: spot.ownerId });
    return Promise.resolve();
  }

  save(spot: Spot): Promise<boolean> {
    if (this.rows.get(spot.id)?.version !== spot.version) return Promise.resolve(false);
    this.write(spot);
    return Promise.resolve(true);
  }

  /** What a concurrent writer does between a read and a save (F1). */
  bumpVersion(id: string): void {
    const row = this.rows.get(id);
    if (row === undefined) throw new Error(`spot ${id} is not stored`);
    this.rows.set(id, { ...row, version: row.version + 1 });
  }

  private write(spot: Spot): void {
    const events = spot.pullEvents();
    this.rows.set(spot.id, {
      id: spot.id,
      version: spot.version,
      ownerId: spot.ownerId,
      status: spot.status,
      printedAt: spot.printedAt,
      createdAt: spot.createdAt,
      installation: spot.installation,
    });
    this.recorder.record(events);
  }
}
