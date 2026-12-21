import type { DomainEventRecorder } from '@bf/kernel';
import { Spot, type SpotSnapshot } from '../../domain/spot.aggregate.js';
import type {
  SpotAuditEntry,
  SpotCreation,
  SpotCreationKey,
  SpotRepository,
} from './spot.repository.port.js';

/** An audit row as the double keeps it: the entry with the plate and the version it produced. */
export interface StoredAudit extends SpotAuditEntry {
  readonly spotId: string;
  readonly version: number;
}

const keyOf = (key: SpotCreationKey) => `${key.actorId}:${key.requestId}`;

/**
 * The in-memory double of SpotRepository (TST-5): snapshots, creation keys and audit rows, so a test sees only what was
 * saved. A save with a stale version writes nothing, like the Drizzle UPDATE that matches no row. No locks: the double
 * runs one command at a time.
 */
export class InMemorySpotRepository implements SpotRepository {
  readonly rows = new Map<string, SpotSnapshot>();
  readonly creations = new Map<string, SpotCreation>();
  readonly audit: StoredAudit[] = [];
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

  add(spot: Spot, key: SpotCreationKey, audit: SpotAuditEntry): Promise<void> {
    if (this.rows.has(spot.id)) throw new Error(`spot ${spot.id} exists`);
    this.write(spot, audit);
    this.creations.set(keyOf(key), { spotId: spot.id, ownerId: spot.ownerId });
    return Promise.resolve();
  }

  save(spot: Spot, audit: SpotAuditEntry): Promise<boolean> {
    if (this.rows.get(spot.id)?.version !== spot.version) return Promise.resolve(false);
    this.write(spot, audit);
    return Promise.resolve(true);
  }

  /** What a concurrent writer does between a read and a save (F1). */
  bumpVersion(id: string): void {
    const row = this.rows.get(id);
    if (row === undefined) throw new Error(`spot ${id} is not stored`);
    this.rows.set(id, { ...row, version: row.version + 1 });
  }

  private write(spot: Spot, audit: SpotAuditEntry): void {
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
    this.audit.push({ ...audit, spotId: spot.id, version: spot.version });
    this.recorder.record(events);
  }
}
