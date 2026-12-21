/** Where a QR plate is in its life (specs/spot-lifecycle, State machine); the values are what the database stores. */
export enum SpotStatus {
  /** Issued; the plate is not received yet. */
  Draft = 'draft',
  /** The finished plate is in the operator's hands. */
  Printed = 'printed',
  /** On site; the card is being prepared and visitors see nothing. */
  Installed = 'installed',
  /** On site with a complete card, waiting for the administrator. */
  PendingActivation = 'pending_activation',
  /** On site and open to signed-in visitors. */
  Active = 'active',
  /** On site and paused; only the administrator opens it again. */
  Inactive = 'inactive',
  /** Taken off its place; the installation is closed. */
  Removed = 'removed',
  /** Out of service for good; nothing changes it any more. */
  Archived = 'archived',
}

/** Why a plate is written off (`writeOff`): it is gone, not in the operator's hands. */
export enum WriteOffReason {
  Lost = 'lost',
  Destroyed = 'destroyed',
}

/** The states in which the plate hangs on its place and has exactly one open installation (Invariants 2). */
export const ON_SITE: ReadonlySet<SpotStatus> = new Set([
  SpotStatus.Installed,
  SpotStatus.PendingActivation,
  SpotStatus.Active,
  SpotStatus.Inactive,
]);
