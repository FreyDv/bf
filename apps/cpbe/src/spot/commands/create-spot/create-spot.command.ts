import { Command, type CommandMetadata } from '@bf/kernel';

/** Issue a plate for an owner the administrator names; `requestId` makes a repeated call return the same plate (A2). */
export class CreateSpot extends Command {
  constructor(
    metadata: CommandMetadata,
    readonly ownerId: string,
    readonly requestId: string,
  ) {
    super(metadata);
  }
}
