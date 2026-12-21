import { SpotContent } from './value-objects/spot-content.value-object.js';
import type { SpotLocation } from './value-objects/spot-location.value-object.js';

/**
 * One stay of a plate on one place (BDR-003): its own id, place, card and time on site. An immutable snapshot - a change
 * returns a new one, which the root puts back with `change`, so the state message notices it. A closed installation
 * never changes again. Its identity is its id (DOM-E2).
 */
export class SpotInstallation {
  private constructor(
    readonly id: string,
    readonly location: SpotLocation,
    readonly content: SpotContent,
    readonly installedAt: Date,
    readonly removedAt: Date | null,
  ) {
    if (removedAt !== null && removedAt < installedAt) {
      // The time comes from the server clock: removal before installation is a clock fault, not a choice (Algorithms 4).
      throw new Error(`installation ${id}: removed before it was installed`);
    }
  }

  /** A new installation starts with an empty card (Invariants 4). */
  static open(id: string, location: SpotLocation, now: Date): SpotInstallation {
    return new SpotInstallation(id, location, SpotContent.empty(), now, null);
  }

  /** Rebuilt from stored values; the chronology is checked like on creation. */
  static restore(
    id: string,
    location: SpotLocation,
    content: SpotContent,
    installedAt: Date,
    removedAt: Date | null,
  ): SpotInstallation {
    return new SpotInstallation(id, location, content, installedAt, removedAt);
  }

  get isOpen(): boolean {
    return this.removedAt === null;
  }

  withContent(content: SpotContent): SpotInstallation {
    this.assertOpen('change the card');
    return new SpotInstallation(this.id, this.location, content, this.installedAt, null);
  }

  withLocation(location: SpotLocation): SpotInstallation {
    this.assertOpen('correct the location');
    return new SpotInstallation(this.id, location, this.content, this.installedAt, null);
  }

  close(now: Date): SpotInstallation {
    this.assertOpen('close');
    return new SpotInstallation(this.id, this.location, this.content, this.installedAt, now);
  }

  private assertOpen(action: string): void {
    if (!this.isOpen) throw new Error(`installation ${this.id}: cannot ${action} once closed`);
  }
}
