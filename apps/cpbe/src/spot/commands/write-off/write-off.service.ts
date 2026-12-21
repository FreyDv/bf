import { Injectable } from '@nestjs/common';
import { CommandHandlerFor } from '@bf/command-bus';
import type { CommandHandler, Result } from '@bf/kernel';
import {
  SpotChange,
  type SpotAccessRefusal,
  type SpotVersion,
} from '../../application/spot-change.js';
import type { SpotInvalidTransitionError } from '../../domain/spot.errors.js';
import { WriteOffSpot } from './write-off.command.js';

type Refusal = SpotAccessRefusal | SpotInvalidTransitionError;

/** `spot.writeOff`: the reason is in WRITTEN_OFF and in the audit log (acceptance). */
@Injectable()
@CommandHandlerFor(WriteOffSpot)
export class WriteOffSpotService implements CommandHandler<WriteOffSpot, SpotVersion, Refusal> {
  constructor(private readonly change: SpotChange) {}

  execute(command: WriteOffSpot): Promise<Result<SpotVersion, Refusal>> {
    return this.change.apply<Refusal>(command, 'writeOff', (spot, now) =>
      spot.writeOff(command.reason, now).map(() => command.reason as string),
    );
  }
}
