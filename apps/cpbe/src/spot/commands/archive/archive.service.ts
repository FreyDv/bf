import { Injectable } from '@nestjs/common';
import { CommandHandlerFor } from '@bf/command-bus';
import type { CommandHandler, Result } from '@bf/kernel';
import {
  SpotChange,
  withoutReason,
  type SpotAccessRefusal,
  type SpotVersion,
} from '../../application/spot-change.js';
import type { SpotInvalidTransitionError } from '../../domain/spot.errors.js';
import { ArchiveSpot } from './archive.command.js';

type Refusal = SpotAccessRefusal | SpotInvalidTransitionError;

/** `spot.archive` (specs/spot-lifecycle, State machine). */
@Injectable()
@CommandHandlerFor(ArchiveSpot)
export class ArchiveSpotService implements CommandHandler<ArchiveSpot, SpotVersion, Refusal> {
  constructor(private readonly change: SpotChange) {}

  execute(command: ArchiveSpot): Promise<Result<SpotVersion, Refusal>> {
    return this.change.apply<Refusal>(command, 'archive', (spot) => withoutReason(spot.archive()));
  }
}
