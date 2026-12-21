import { Spot } from '../domain/spot.aggregate.js';
import { SpotInstallation } from '../domain/spot-installation.entity.js';
import { SpotStatus } from '../domain/spot.types.js';
import { SpotContent } from '../domain/value-objects/spot-content.value-object.js';
import { SpotLocation } from '../domain/value-objects/spot-location.value-object.js';
import type { spot, spotInstallation } from './spot.persistence-model.js';

type SpotRow = typeof spot.$inferSelect;
type InstallationRow = typeof spotInstallation.$inferSelect;
type SpotInsert = typeof spot.$inferInsert;
type InstallationInsert = typeof spotInstallation.$inferInsert;

const STATUSES = new Set<string>(Object.values(SpotStatus));

/**
 * Rows to aggregate and back (INF-5). A row is not trusted (VAL-4): an unknown status, coordinates out of range or a
 * repeated photo fail here, a broken `validate()` table in `Spot.restore` (F5).
 */
export const SpotMapper = {
  toDomain(row: SpotRow, installation: InstallationRow | null, photoIds: readonly string[]): Spot {
    if (!STATUSES.has(row.status))
      throw new Error(`spot ${row.id}: unknown status in the database`);
    return Spot.restore({
      id: row.id,
      version: row.version,
      ownerId: row.ownerId,
      status: row.status as SpotStatus,
      printedAt: row.printedAt,
      createdAt: row.createdAt,
      installation: installation === null ? null : installationOf(row.id, installation, photoIds),
    });
  },

  /** The plate's columns of a save; `version` is the one the pulled events carry, `updatedAt` the time of the write. */
  toPersistence(aggregate: Spot, updatedAt: Date): SpotInsert {
    return {
      id: aggregate.id,
      ownerId: aggregate.ownerId,
      status: aggregate.status,
      printedAt: aggregate.printedAt,
      createdAt: aggregate.createdAt,
      updatedAt,
      version: aggregate.version,
    };
  },

  installationToPersistence(spotId: string, installation: SpotInstallation): InstallationInsert {
    const { location, content } = installation;
    return {
      id: installation.id,
      spotId,
      latitude: location.latitude,
      longitude: location.longitude,
      address: location.address,
      installedAt: installation.installedAt,
      removedAt: installation.removedAt,
      name: content.name,
      description: content.description,
      findingInstructions: content.findingInstructions,
    };
  },
};

function installationOf(
  spotId: string,
  row: InstallationRow,
  photoIds: readonly string[],
): SpotInstallation {
  const location = SpotLocation.create({
    latitude: row.latitude,
    longitude: row.longitude,
    address: row.address,
  });
  const content = SpotContent.create({
    name: row.name,
    description: row.description,
    findingInstructions: row.findingInstructions,
    photoIds,
  });
  if (location.isErr() || content.isErr()) {
    throw new Error(`spot ${spotId}: installation ${row.id} does not hold in the database`);
  }
  return SpotInstallation.restore(
    row.id,
    location.value,
    content.value,
    row.installedAt,
    row.removedAt,
  );
}
