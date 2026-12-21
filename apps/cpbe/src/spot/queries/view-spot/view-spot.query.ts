import { Query } from '@bf/kernel';

/** A signed-in visitor opens a plate's card (`spot.view`); the router refuses a guest before this (G8). */
export class ViewSpot extends Query {
  constructor(readonly spotId: string) {
    super();
  }
}
