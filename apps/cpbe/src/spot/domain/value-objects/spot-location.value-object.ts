import { err, ok, type Result } from '@bf/kernel';
import { SpotInvalidLocationError } from '../spot.errors.js';

export interface SpotLocationProps {
  readonly latitude: number;
  readonly longitude: number;
  readonly address: string | null;
}

/**
 * Where a plate hangs (DOM-V2): finite coordinates within [-90, 90] and [-180, 180], bounds included (Invariants 2),
 * and an optional address, trimmed, an empty one stored as null. Length limits are the request DTO's (VAL-1).
 */
export class SpotLocation implements SpotLocationProps {
  private constructor(
    readonly latitude: number,
    readonly longitude: number,
    readonly address: string | null,
  ) {}

  static create(raw: SpotLocationProps): Result<SpotLocation, SpotInvalidLocationError> {
    const { latitude, longitude } = raw;
    if (
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      Math.abs(latitude) > 90 ||
      Math.abs(longitude) > 180
    ) {
      return err(new SpotInvalidLocationError());
    }
    const address = raw.address?.trim() ?? '';
    return ok(new SpotLocation(latitude, longitude, address === '' ? null : address));
  }
}
