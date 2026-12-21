import { Query } from '@bf/kernel';

/** The operator's card of one plate (`spot.get`); `actorId` comes from the verified token. */
export class GetSpot extends Query {
  constructor(
    readonly actorId: string,
    readonly spotId: string,
  ) {
    super();
  }
}
