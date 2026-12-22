import { AggregateRoot, err, ok, type JsonObject, type Result } from '@bf/kernel';
import { SpotInstallation } from './spot-installation.entity.js';
import {
  SpotIncompleteContentError,
  SpotInvalidReasonError,
  SpotInvalidTransitionError,
} from './spot.errors.js';
import { ON_SITE, SpotStatus, type WriteOffReason } from './spot.types.js';
import type { SpotContent } from './value-objects/spot-content.value-object.js';
import type { SpotLocation } from './value-objects/spot-location.value-object.js';

interface SpotProps {
  ownerId: string;
  status: SpotStatus;
  printedAt: Date | null;
  createdAt: Date;
  /** The latest installation, open or closed; null only before the first one. Earlier ones are not loaded. */
  installation: SpotInstallation | null;
}

/** A plate as the repository stores it; `restore` rebuilds the aggregate from it. */
export interface SpotSnapshot extends SpotProps {
  readonly id: string;
  readonly version: number;
}

type Transition = Result<void, SpotInvalidTransitionError>;
type CompleteTransition = Result<void, SpotInvalidTransitionError | SpotIncompleteContentError>;

const DONE = ok(undefined);
const refuse = () => err(new SpotInvalidTransitionError());

/**
 * One physical QR plate for its whole service life (BDR-003; specs/spot-lifecycle, Core concepts). The UUID and the
 * printed address never change; every stay on a place is an installation with its own card. Every method checks
 * everything before its first `change`, so a refusal leaves no change and no event; a forbidden transition is a
 * `Result` because a stale screen can ask for it (ERR-2), a broken chronology throws (clock fault, ERR-3).
 */
export class Spot extends AggregateRoot<SpotProps> {
  protected get aggregateType(): string {
    return 'SPOT';
  }

  /** A new plate in DRAFT, without an installation; the CREATED state message says it (State machine). */
  static create(id: string, ownerId: string, now: Date): Spot {
    return new Spot(
      id,
      { ownerId, status: SpotStatus.Draft, printedAt: null, createdAt: now, installation: null },
      0,
      true,
    );
  }

  /** From checked rows, without events; a snapshot that breaks the `validate()` table throws (F5). */
  static restore(snapshot: SpotSnapshot): Spot {
    const { id, version, ...props } = snapshot;
    const spot = new Spot(id, { ...props }, version, false);
    spot.validate();
    return spot;
  }

  get ownerId(): string {
    return this.props.ownerId;
  }

  get status(): SpotStatus {
    return this.props.status;
  }

  get printedAt(): Date | null {
    return this.props.printedAt;
  }

  get createdAt(): Date {
    return this.props.createdAt;
  }

  get installation(): SpotInstallation | null {
    return this.props.installation;
  }

  /** The open installation, or null when the plate is not on site. */
  get openInstallation(): SpotInstallation | null {
    const installation = this.props.installation;
    return installation?.isOpen === true ? installation : null;
  }

  /** Only ACTIVE opens the card to a visitor (Invariants 3). */
  get isVisible(): boolean {
    return this.props.status === SpotStatus.Active;
  }

  get isOnSite(): boolean {
    return ON_SITE.has(this.props.status);
  }

  /** The finished plate is in hand; generating a QR does not confirm it (Invariants 1). */
  confirmPrinted(now: Date): Transition {
    if (this.props.status !== SpotStatus.Draft) return refuse();
    this.change('printedAt', now);
    this.moveTo(SpotStatus.Printed, 'PRINTED');
    return DONE;
  }

  install(installationId: string, location: SpotLocation, now: Date): Transition {
    if (this.props.status !== SpotStatus.Printed) return refuse();
    this.openOn(installationId, location, now, 'INSTALLED');
    return DONE;
  }

  /** A new place, or the same one again: a new installation with an empty card (E2, E3). */
  reinstall(installationId: string, location: SpotLocation, now: Date): Transition {
    if (this.props.status !== SpotStatus.Removed) return refuse();
    const previous = this.props.installation;
    if (previous !== null && previous.removedAt !== null && now < previous.removedAt) {
      throw new Error(`spot ${this.id}: installed before the previous removal`);
    }
    this.openOn(installationId, location, now, 'REINSTALLED');
    return DONE;
  }

  /** The whole card; in PENDING_ACTIVATION it withdraws the request, in ACTIVE it must stay complete (D1, D2). */
  updateContent(content: SpotContent): CompleteTransition {
    const installation = this.openInstallation;
    if (!this.isOnSite || installation === null) return refuse();
    if (this.props.status === SpotStatus.Active && !content.isComplete) {
      return err(new SpotIncompleteContentError());
    }
    this.change('installation', installation.withContent(content));
    this.record('CONTENT_UPDATED', { installationId: installation.id });
    this.withdrawRequest(installation.id);
    return DONE;
  }

  /** A mistake in the coordinates of the same installation; a moved plate is `remove` and `reinstall` (E4). */
  correctLocation(location: SpotLocation): Transition {
    const installation = this.openInstallation;
    if (!this.isOnSite || installation === null) return refuse();
    this.change('installation', installation.withLocation(location));
    this.record('LOCATION_CORRECTED', { installationId: installation.id });
    this.withdrawRequest(installation.id);
    return DONE;
  }

  submitForActivation(): CompleteTransition {
    if (this.props.status !== SpotStatus.Installed) return refuse();
    const completeness = this.assertComplete();
    if (completeness.isErr()) return completeness;
    this.moveTo(SpotStatus.PendingActivation, 'ACTIVATION_REQUESTED');
    return DONE;
  }

  /** The reason is kept only in ACTIVATION_REJECTED; a blank one is refused before the transition (C3). */
  rejectActivation(
    reason: string,
  ): Result<void, SpotInvalidReasonError | SpotInvalidTransitionError> {
    const text = reason.trim();
    if (text === '') return err(new SpotInvalidReasonError());
    if (this.props.status !== SpotStatus.PendingActivation) return refuse();
    this.moveTo(SpotStatus.Installed, 'ACTIVATION_REJECTED', { reason: text });
    return DONE;
  }

  activate(): CompleteTransition {
    if (this.props.status !== SpotStatus.PendingActivation) return refuse();
    const completeness = this.assertComplete();
    if (completeness.isErr()) return completeness;
    this.moveTo(SpotStatus.Active, 'ACTIVATED');
    return DONE;
  }

  deactivate(): Transition {
    if (this.props.status !== SpotStatus.Active) return refuse();
    this.moveTo(SpotStatus.Inactive, 'DEACTIVATED');
    return DONE;
  }

  /** Back on show without a new request, if the card is complete again (D5). */
  reactivate(): CompleteTransition {
    if (this.props.status !== SpotStatus.Inactive) return refuse();
    const completeness = this.assertComplete();
    if (completeness.isErr()) return completeness;
    this.moveTo(SpotStatus.Active, 'REACTIVATED');
    return DONE;
  }

  /** Off its place: the installation closes, the QR closes at once; a pending request ends with it (C6). */
  remove(now: Date): Transition {
    const installation = this.openInstallation;
    if (!this.isOnSite || installation === null) return refuse();
    const closed = installation.close(now);
    this.change('installation', closed);
    this.change('status', SpotStatus.Removed);
    this.record('REMOVED', {
      installationId: closed.id,
      removedAt: now.toISOString(),
    });
    return DONE;
  }

  /** The ordinary end of service: the plate is in hand, or never arrived (E5, E6). */
  archive(): Transition {
    const from = this.props.status;
    if (from !== SpotStatus.Draft && from !== SpotStatus.Printed && from !== SpotStatus.Removed) {
      return refuse();
    }
    this.moveTo(SpotStatus.Archived, 'ARCHIVED');
    return DONE;
  }

  /** The plate is gone (stolen, destroyed, lost): an open installation closes with the command's time (E7, E8). */
  writeOff(reason: WriteOffReason, now: Date): Transition {
    const from = this.props.status;
    if (from === SpotStatus.Draft || from === SpotStatus.Archived) return refuse();
    let last = this.props.installation;
    if (last?.isOpen === true) {
      last = last.close(now);
      this.change('installation', last);
    }
    this.change('status', SpotStatus.Archived);
    this.record('WRITTEN_OFF', {
      reason,
      installationId: last?.id ?? null,
      removedAt: last?.removedAt?.toISOString() ?? null,
    });
    return DONE;
  }

  /**
   * The table of specs/spot-lifecycle, «Что проверяет validate()»: status, print time and installation agree, and a card
   * on request or on show is complete. A violation is a bug or bad data (VAL-1), so it throws.
   */
  protected override validate(): void {
    const { status, printedAt, installation } = this.props;
    const fail = (rule: string): never => {
      throw new Error(`spot ${this.id}: ${rule} (status ${status})`);
    };
    const printed = printedAt !== null;
    switch (status) {
      case SpotStatus.Draft:
        if (printed || installation !== null) fail('a draft has no print time and no installation');
        break;
      case SpotStatus.Printed:
        if (!printed || installation !== null)
          fail('a printed plate has a print time and no installation');
        break;
      case SpotStatus.Installed:
      case SpotStatus.Inactive:
      case SpotStatus.PendingActivation:
      case SpotStatus.Active:
        if (!printed || installation?.isOpen !== true)
          fail('a plate on site has an open installation');
        if (
          (status === SpotStatus.PendingActivation || status === SpotStatus.Active) &&
          installation?.content.isComplete !== true
        ) {
          fail('a card on request or on show is complete');
        }
        break;
      case SpotStatus.Removed:
        if (!printed || installation === null || installation.isOpen) {
          fail('a removed plate has a closed installation');
        }
        break;
      case SpotStatus.Archived:
        if (installation?.isOpen === true) fail('an archived plate has no open installation');
        if (!printed && installation !== null)
          fail('a plate archived as a draft was never installed');
        break;
      default:
        fail('unknown status');
    }
  }

  /** The names match the aggregate's fields, because the kernel builds `changed` from them (State machine, События). */
  protected state(): JsonObject {
    const installation = this.props.installation;
    return {
      id: this.id,
      ownerId: this.props.ownerId,
      status: this.props.status,
      printedAt: this.props.printedAt?.toISOString() ?? null,
      createdAt: this.props.createdAt.toISOString(),
      installation:
        installation === null
          ? null
          : {
              id: installation.id,
              installedAt: installation.installedAt.toISOString(),
              removedAt: installation.removedAt?.toISOString() ?? null,
            },
    };
  }

  private openOn(
    installationId: string,
    location: SpotLocation,
    now: Date,
    event: 'INSTALLED' | 'REINSTALLED',
  ): void {
    this.change('installation', SpotInstallation.open(installationId, location, now));
    this.change('status', SpotStatus.Installed);
    this.record(event, { installationId, installedAt: now.toISOString() });
  }

  /** An edit while the request waits takes the request back: the administrator approves what the owner submitted. */
  private withdrawRequest(installationId: string): void {
    if (this.props.status !== SpotStatus.PendingActivation) return;
    this.change('status', SpotStatus.Installed);
    this.record('ACTIVATION_INVALIDATED', { installationId });
  }

  private assertComplete(): Result<void, SpotIncompleteContentError> {
    return this.openInstallation?.content.isComplete === true
      ? DONE
      : err(new SpotIncompleteContentError());
  }

  private moveTo(status: SpotStatus, event: string, payload: JsonObject = {}): void {
    this.change('status', status);
    const installationId = this.openInstallation?.id;
    this.record(event, installationId === undefined ? payload : { installationId, ...payload });
  }
}
