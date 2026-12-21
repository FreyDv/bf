import { Command, type CommandMetadata } from '@bf/kernel';
import type {
  SpotAccessRefusal,
  SpotCommandInput,
  SpotVersion,
} from '../../application/spot-change.js';
import type { SpotContentProps } from '../../domain/value-objects/spot-content.value-object.js';
import type {
  SpotInvalidMediaError,
  SpotInvalidTransitionError,
  SpotIncompleteContentError,
} from '../../domain/spot.errors.js';

export type UpdateSpotContentRefusal =
  | SpotAccessRefusal
  | SpotInvalidMediaError
  | SpotInvalidTransitionError
  | SpotIncompleteContentError;

/** The whole card of the open installation; a partial card is a valid card (B2). */
export class UpdateSpotContent
  extends Command<SpotVersion, UpdateSpotContentRefusal>
  implements SpotCommandInput
{
  constructor(
    metadata: CommandMetadata,
    readonly spotId: string,
    readonly expectedVersion: number,
    readonly content: SpotContentProps,
  ) {
    super(metadata);
  }
}
