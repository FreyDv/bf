import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { CLOCK, DOMAIN_EVENT_RECORDER } from '@bf/command-bus';
import { DATABASE, type Database } from '@bf/database';
import type { Clock, DomainEventRecorder } from '@bf/kernel';
import type {
  SpotAuditEntry,
  SpotCreation,
  SpotCreationKey,
  SpotRepository,
} from '../application/ports/spot.repository.port.js';
import type { Spot } from '../domain/spot.aggregate.js';
import { SpotMapper } from './spot.mapper.js';
import {
  spot,
  spotAudit,
  spotCreation,
  spotInstallation,
  spotMedia,
} from './spot.persistence-model.js';

/**
 * The plates in Postgres (INF-4; specs/spot-lifecycle, Algorithms 2, 3). A change is an UPDATE guarded by the version
 * the command read: zero rows is a concurrent write, reported as false, and the bus rolls the transaction back. Only
 * the latest installation is loaded and written; closed ones stay as they were.
 */
@Injectable()
export class DrizzleSpotRepository implements SpotRepository {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(DOMAIN_EVENT_RECORDER) private readonly recorder: DomainEventRecorder,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async findById(id: string): Promise<Spot | null> {
    const executor = this.database.executor;
    const [row] = await executor.select().from(spot).where(eq(spot.id, id));
    if (row === undefined) return null;
    // The open installation if there is one, else the one installed last (Data contracts).
    const [installation] = await executor
      .select()
      .from(spotInstallation)
      .where(eq(spotInstallation.spotId, id))
      .orderBy(sql`${spotInstallation.removedAt} is null desc`, desc(spotInstallation.installedAt))
      .limit(1);
    const photos =
      installation === undefined
        ? []
        : await executor
            .select({ mediaId: spotMedia.mediaId })
            .from(spotMedia)
            .where(eq(spotMedia.installationId, installation.id))
            .orderBy(asc(spotMedia.sortOrder));
    return SpotMapper.toDomain(
      row,
      installation ?? null,
      photos.map((p) => p.mediaId),
    );
  }

  async lockCreation(key: SpotCreationKey): Promise<void> {
    await this.database.executor.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`spot.creation:${key.actorId}:${key.requestId}`}, 0))`,
    );
  }

  async findCreation(key: SpotCreationKey): Promise<SpotCreation | null> {
    const [row] = await this.database.executor
      .select({ spotId: spotCreation.spotId, ownerId: spot.ownerId })
      .from(spotCreation)
      .innerJoin(spot, eq(spot.id, spotCreation.spotId))
      .where(and(eq(spotCreation.actorId, key.actorId), eq(spotCreation.requestId, key.requestId)));
    return row ?? null;
  }

  async add(aggregate: Spot, key: SpotCreationKey, audit: SpotAuditEntry): Promise<void> {
    const events = aggregate.pullEvents();
    const executor = this.database.executor;
    await executor.insert(spot).values(SpotMapper.toPersistence(aggregate, this.clock.now()));
    await executor.insert(spotCreation).values({ ...key, spotId: aggregate.id });
    await this.writeAudit(aggregate, audit);
    this.recorder.record(events);
  }

  async save(aggregate: Spot, audit: SpotAuditEntry): Promise<boolean> {
    const stored = aggregate.version;
    const events = aggregate.pullEvents();
    const executor = this.database.executor;
    const updated = await executor
      .update(spot)
      .set(SpotMapper.toPersistence(aggregate, this.clock.now()))
      .where(and(eq(spot.id, aggregate.id), eq(spot.version, stored)))
      .returning({ id: spot.id });
    if (updated.length === 0) return false;

    const installation = aggregate.installation;
    if (installation !== null) {
      const row = SpotMapper.installationToPersistence(aggregate.id, installation);
      // Id, plate and installation time never change after the insert (DOM-E4).
      const changing = {
        latitude: row.latitude,
        longitude: row.longitude,
        address: row.address,
        removedAt: row.removedAt,
        name: row.name,
        description: row.description,
        findingInstructions: row.findingInstructions,
      };
      await executor
        .insert(spotInstallation)
        .values(row)
        .onConflictDoUpdate({ target: spotInstallation.id, set: changing });
      await executor.delete(spotMedia).where(eq(spotMedia.installationId, installation.id));
      const photos = installation.content.photoIds.map((mediaId, sortOrder) => ({
        installationId: installation.id,
        mediaId,
        sortOrder,
      }));
      if (photos.length > 0) await executor.insert(spotMedia).values(photos);
    }
    await this.writeAudit(aggregate, audit);
    this.recorder.record(events);
    return true;
  }

  private async writeAudit(aggregate: Spot, audit: SpotAuditEntry): Promise<void> {
    await this.database.executor.insert(spotAudit).values({
      spotId: aggregate.id,
      version: aggregate.version,
      actorId: audit.actorId,
      operation: audit.operation,
      occurredAt: audit.occurredAt,
      reason: audit.reason,
    });
  }
}
