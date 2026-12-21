import { Inject, Injectable } from '@nestjs/common';
import { CommandHandlerFor, ID_GENERATOR } from '@bf/command-bus';
import { err, type CommandHandler, type IdGenerator, type Result } from '@bf/kernel';
import {
  SpotChange,
  withoutReason,
  type SpotAccessRefusal,
  type SpotVersion,
} from '../../application/spot-change.js';
import type {
  SpotInvalidLocationError,
  SpotInvalidTransitionError,
} from '../../domain/spot.errors.js';
import { SpotLocation } from '../../domain/value-objects/spot-location.value-object.js';
import { ReinstallSpot } from './reinstall.command.js';

type Refusal = SpotAccessRefusal | SpotInvalidLocationError | SpotInvalidTransitionError;

/** `spot.reinstall` (specs/spot-lifecycle, State machine); the installation id comes from the IdGenerator port. */
@Injectable()
@CommandHandlerFor(ReinstallSpot)
export class ReinstallSpotService implements CommandHandler<ReinstallSpot, SpotVersion, Refusal> {
  constructor(
    private readonly change: SpotChange,
    @Inject(ID_GENERATOR) private readonly ids: IdGenerator,
  ) {}

  execute(command: ReinstallSpot): Promise<Result<SpotVersion, Refusal>> {
    return this.change.apply<Refusal>(command, 'reinstall', (spot, now) => {
      const location = SpotLocation.create(command.location);
      if (location.isErr()) return err(location.error);
      return withoutReason(spot.reinstall(this.ids.next(), location.value, now));
    });
  }
}
