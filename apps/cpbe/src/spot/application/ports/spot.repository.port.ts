import type { Spot } from '../../domain/spot.aggregate.js';

/** One row of the audit log per successful command (Data contracts, `spot_audit`); the version is the aggregate's. */
export interface SpotAuditEntry {
  readonly actorId: string;
  /** The procedure name without `spot.`, even when the command raised two events. */
  readonly operation: string;
  readonly occurredAt: Date;
  /** The reason of a rejection or a write-off; null otherwise. */
  readonly reason: string | null;
}

/** The idempotency key of `create`: the same actor sending the same request id gets the same plate (A2). */
export interface SpotCreationKey {
  readonly actorId: string;
  readonly requestId: string;
}

export interface SpotCreation {
  readonly spotId: string;
  readonly ownerId: string;
}

/**
 * The plates (INF-4). `save` writes only if the stored version is still the one the aggregate was read with, and returns
 * false when it moved (VERSION_CONFLICT, F1); then nothing is written and the instance is thrown away. The aggregate, its
 * installation, card, audit row and events are written in the command's one transaction (Algorithms 2, 3).
 */
export interface SpotRepository {
  findById(id: string): Promise<Spot | null>;
  /** Serialises two `create` calls with one key (Algorithms 3); held until the transaction ends. */
  lockCreation(key: SpotCreationKey): Promise<void>;
  findCreation(key: SpotCreationKey): Promise<SpotCreation | null>;
  /** A new plate with its creation key and first audit row. */
  add(spot: Spot, key: SpotCreationKey, audit: SpotAuditEntry): Promise<void>;
  save(spot: Spot, audit: SpotAuditEntry): Promise<boolean>;
}
