import { err, ok, type Result } from '@bf/kernel';
import { SpotForbiddenError, SpotNotFoundError } from './spot.errors.js';

/** Who acts: a signed-in customer, and whether their id is the configured administrator (Trust boundaries). */
export interface SpotActor {
  readonly id: string;
  readonly isAdmin: boolean;
}

/** The operator operations on one plate; the procedure names of specs/spot-lifecycle without the `spot.` prefix. */
export type SpotOperation =
  | 'get'
  | 'generateQr'
  | 'photoUpload'
  | 'confirmPrinted'
  | 'install'
  | 'reinstall'
  | 'updateContent'
  | 'correctLocation'
  | 'submitForActivation'
  | 'rejectActivation'
  | 'activate'
  | 'deactivate'
  | 'reactivate'
  | 'remove'
  | 'archive'
  | 'writeOff';

/** What the owner of a plate may do on their own plates; everything else is the administrator's (Trust boundaries). */
const OWNER_OPERATIONS: ReadonlySet<SpotOperation> = new Set<SpotOperation>([
  'get',
  'generateQr',
  'photoUpload',
  'install',
  'reinstall',
  'updateContent',
  'correctLocation',
  'submitForActivation',
  'deactivate',
  'remove',
]);

/**
 * The rights matrix of specs/spot-lifecycle (DOM-S1: it spans the plate and the actor, and the plate must not know about
 * roles). A plate the actor neither administers nor owns is NOT_FOUND, so the answer does not confirm it exists; a
 * visible plate whose operation the role lacks is FORBIDDEN. One ground is enough when a person is both (G4).
 */
export function authorize(
  actor: SpotActor,
  ownerId: string,
  operation: SpotOperation,
): Result<void, SpotNotFoundError | SpotForbiddenError> {
  if (actor.isAdmin) return ok(undefined);
  if (actor.id !== ownerId) return err(new SpotNotFoundError());
  return OWNER_OPERATIONS.has(operation) ? ok(undefined) : err(new SpotForbiddenError());
}

/** Only the administrator issues plates (G1, G7). */
export function authorizeCreate(actor: SpotActor): Result<void, SpotForbiddenError> {
  return actor.isAdmin ? ok(undefined) : err(new SpotForbiddenError());
}
