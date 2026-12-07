/** One accepted registration or login (`customer_access_event`). */
export interface AccessLogEntry {
  /** The Action's event id: the idempotency key. */
  readonly eventId: string;
  readonly customerId: string;
  readonly kind: 'registration' | 'login';
  readonly auth0UserId: string;
  readonly email: string;
  readonly connection: string;
  readonly ip: string | null;
  /** At most 512 characters: the request DTO cuts a longer one. */
  readonly userAgent: string | null;
  readonly occurredAt: Date;
}

/**
 * The record of registrations and logins (specs/customer-access). A log, not an aggregate: rows are appended and
 * expire, nothing changes one. The IP and the User-Agent stay here and never reach an event (ERR-6).
 */
export interface AccessLog {
  /**
   * Whether this event is already recorded. Locks the event id first, until COMMIT: a concurrent call with the same id
   * waits and then sees the first one's row, so a repeat is answered as a repeat, never as a conflict.
   */
  has(eventId: string): Promise<boolean>;
  append(entry: AccessLogEntry): Promise<void>;
  /** Removes every entry of this customer: a displaced customer goes with its record. */
  removeOf(customerId: string): Promise<void>;
  /** Removes the entries that occurred before `cutoff`. */
  removeOccurredBefore(cutoff: Date): Promise<void>;
}
