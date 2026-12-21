import { Query } from '@bf/kernel';
import type { SpotNotFoundError, SpotForbiddenError } from '../../domain/spot.errors.js';
import type { SpotStatus } from '../../domain/spot.types.js';

/** The read shape of `spot.get`, in primitives (APP-2); the router whitelists it into the response DTO. */
export interface SpotDetails {
  readonly spotId: string;
  readonly ownerId: string;
  readonly status: SpotStatus;
  readonly version: number;
  readonly printedAt: Date | null;
  /** The open installation; null when the plate is not on site. */
  readonly installation: {
    readonly installationId: string;
    readonly location: {
      readonly latitude: number;
      readonly longitude: number;
      readonly address: string | null;
    };
    readonly installedAt: Date;
  } | null;
  readonly content: {
    readonly name: string | null;
    readonly description: string | null;
    readonly findingInstructions: string | null;
    readonly photoIds: readonly string[];
  } | null;
}

export type GetSpotRefusal = SpotNotFoundError | SpotForbiddenError;

/** The operator's card of one plate (`spot.get`); `actorId` comes from the verified token. */
export class GetSpot extends Query<SpotDetails, GetSpotRefusal> {
  constructor(
    readonly actorId: string,
    readonly spotId: string,
  ) {
    super();
  }
}
