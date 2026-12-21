import { Query } from '@bf/kernel';

/** What a visitor sees: the card of an ACTIVE plate, or only that there is nothing to see. */
export type SpotView =
  | { readonly available: false }
  | {
      readonly available: true;
      readonly name: string | null;
      readonly description: string;
      readonly findingInstructions: string;
      readonly location: {
        readonly latitude: number;
        readonly longitude: number;
        readonly address: string | null;
      };
      /** Links valid for 10 minutes, in the card's order; a lost file is left out (G12). */
      readonly photos: readonly string[];
    };

/** A signed-in visitor opens a plate's card (`spot.view`); the router refuses a guest before this (G8). */
export class ViewSpot extends Query<SpotView> {
  constructor(readonly spotId: string) {
    super();
  }
}
