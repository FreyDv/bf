// The statuses of a QR plate as a cpfe screen sees them (specs/spot-lifecycle, QRY-20): @bf/contracts/cpbe re-exports
// them. The domain keeps its own enum; spot-status.enum.test.ts proves the values are the same.
export enum SpotStatus {
  Draft = 'draft',
  Printed = 'printed',
  Installed = 'installed',
  PendingActivation = 'pending_activation',
  Active = 'active',
  Inactive = 'inactive',
  Removed = 'removed',
  Archived = 'archived',
}

export enum WriteOffReason {
  Lost = 'lost',
  Destroyed = 'destroyed',
}
