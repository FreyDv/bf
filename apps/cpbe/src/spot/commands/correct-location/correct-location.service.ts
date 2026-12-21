import { Injectable } from '@nestjs/common';
import { CommandHandlerFor } from '@bf/command-bus';
import { err, type CommandHandler, type Result } from '@bf/kernel';
import { SpotChange, withoutReason, type SpotVersion } from '../../application/spot-change.js';
import { SpotLocation } from '../../domain/value-objects/spot-location.value-object.js';
import {
  CorrectSpotLocation,
  type CorrectSpotLocationRefusal,
} from './correct-location.command.js';

/** `spot.correctLocation` (specs/spot-lifecycle, State machine); the installation id comes from the IdGenerator port. */
@Injectable()
@CommandHandlerFor(CorrectSpotLocation)
export class CorrectSpotLocationService implements CommandHandler<CorrectSpotLocation> {
  constructor(private readonly change: SpotChange) {}

  execute(command: CorrectSpotLocation): Promise<Result<SpotVersion, CorrectSpotLocationRefusal>> {
    return this.change.apply<CorrectSpotLocationRefusal>(command, 'correctLocation', (spot) => {
      const location = SpotLocation.create(command.location);
      if (location.isErr()) return err(location.error);
      return withoutReason(spot.correctLocation(location.value));
    });
  }
}
