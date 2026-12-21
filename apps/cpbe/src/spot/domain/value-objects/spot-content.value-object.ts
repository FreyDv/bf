import { err, ok, type Result } from '@bf/kernel';
import { SpotInvalidMediaError } from '../spot.errors.js';

export interface SpotContentProps {
  readonly name: string | null;
  readonly description: string | null;
  readonly findingInstructions: string | null;
  readonly photoIds: readonly string[];
}

const text = (value: string | null): string | null => {
  const trimmed = value?.trim() ?? '';
  return trimmed === '' ? null : trimmed;
};

/**
 * The card of one installation (DOM-V1): texts trimmed, an empty one null; photos by id, in the card's order, each at
 * most once. Whether a photo belongs to the installation and is uploaded the handler checks through a port before the
 * card reaches the aggregate (specs/spot-lifecycle, Методы корня).
 */
export class SpotContent implements SpotContentProps {
  private constructor(
    readonly name: string | null,
    readonly description: string | null,
    readonly findingInstructions: string | null,
    readonly photoIds: readonly string[],
  ) {}

  /** The card of a new installation: nothing carries over from an earlier place (BDR-003). */
  static empty(): SpotContent {
    return new SpotContent(null, null, null, Object.freeze([]));
  }

  static create(raw: SpotContentProps): Result<SpotContent, SpotInvalidMediaError> {
    if (new Set(raw.photoIds).size !== raw.photoIds.length) return err(new SpotInvalidMediaError());
    return ok(
      new SpotContent(
        text(raw.name),
        text(raw.description),
        text(raw.findingInstructions),
        Object.freeze([...raw.photoIds]),
      ),
    );
  }

  /** What publishing needs (Invariants 3): a description, finding instructions and at least one photo. Name and address are optional. */
  get isComplete(): boolean {
    return (
      this.description !== null && this.findingInstructions !== null && this.photoIds.length > 0
    );
  }
}
