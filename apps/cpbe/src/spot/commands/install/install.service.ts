import { Inject, Injectable } from '@nestjs/common';
import { CommandHandlerFor, ID_GENERATOR } from '@bf/command-bus';
import { err, type CommandHandler, type IdGenerator, type Result } from '@bf/kernel';
import { SpotChange, withoutReason, type SpotVersion } from '../../application/spot-change.js';
import { SpotLocation } from '../../domain/value-objects/spot-location.value-object.js';
import { InstallSpot, type InstallSpotRefusal } from './install.command.js';

/** `spot.install` (specs/spot-lifecycle, State machine); the installation id comes from the IdGenerator port. */
@Injectable()
@CommandHandlerFor(InstallSpot)
export class InstallSpotService implements CommandHandler<InstallSpot> {
  constructor(
    private readonly change: SpotChange,
    @Inject(ID_GENERATOR) private readonly ids: IdGenerator,
  ) {}

  execute(command: InstallSpot): Promise<Result<SpotVersion, InstallSpotRefusal>> {
    return this.change.apply<InstallSpotRefusal>(command, 'install', (spot, now) => {
      const location = SpotLocation.create(command.location);
      if (location.isErr()) return err(location.error);
      return withoutReason(spot.install(this.ids.next(), location.value, now));
    });
  }
}
