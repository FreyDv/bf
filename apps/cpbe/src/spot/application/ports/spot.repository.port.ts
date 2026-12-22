import type { Spot } from '../../domain/spot.aggregate.js';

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
 * installation, card and events are written in the command's one transaction (Algorithms 2, 3).
 */
export interface SpotRepository {
  findById(id: string): Promise<Spot | null>;
  /** Serialises two `create` calls with one key (Algorithms 3); held until the transaction ends. */
  lockCreation(key: SpotCreationKey): Promise<void>;
  findCreation(key: SpotCreationKey): Promise<SpotCreation | null>;
  /** A new plate with its creation key. */
  add(spot: Spot, key: SpotCreationKey): Promise<void>;
  save(spot: Spot): Promise<boolean>;
}
