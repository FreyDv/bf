import { Injectable } from '@nestjs/common';
import { CommandHandlerFor } from '@bf/command-bus';
import type { CommandHandler, Result } from '@bf/kernel';
import { SpotChange, withoutReason, type SpotVersion } from '../../application/spot-change.js';
import { ArchiveSpot, type ArchiveSpotRefusal } from './archive.command.js';

/** `spot.archive` (specs/spot-lifecycle, State machine). */
@Injectable()
@CommandHandlerFor(ArchiveSpot)
export class ArchiveSpotService implements CommandHandler<ArchiveSpot> {
  constructor(private readonly change: SpotChange) {}

  execute(command: ArchiveSpot): Promise<Result<SpotVersion, ArchiveSpotRefusal>> {
    return this.change.apply<ArchiveSpotRefusal>(command, 'archive', (spot) =>
      withoutReason(spot.archive()),
    );
  }
}
