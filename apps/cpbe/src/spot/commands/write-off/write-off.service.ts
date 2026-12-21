import { Injectable } from '@nestjs/common';
import { CommandHandlerFor } from '@bf/command-bus';
import type { CommandHandler, Result } from '@bf/kernel';
import { SpotChange, type SpotVersion } from '../../application/spot-change.js';
import { WriteOffSpot, type WriteOffSpotRefusal } from './write-off.command.js';

/** `spot.writeOff`: the reason is in WRITTEN_OFF and in the audit log (acceptance). */
@Injectable()
@CommandHandlerFor(WriteOffSpot)
export class WriteOffSpotService implements CommandHandler<WriteOffSpot> {
  constructor(private readonly change: SpotChange) {}

  execute(command: WriteOffSpot): Promise<Result<SpotVersion, WriteOffSpotRefusal>> {
    return this.change.apply<WriteOffSpotRefusal>(command, 'writeOff', (spot, now) =>
      spot.writeOff(command.reason, now).map(() => command.reason as string),
    );
  }
}
