import type { BlocklistEntry } from '../../domain/customer.types.js';
import type { Email } from '../../domain/value-objects/email.value-object.js';

/** The stop list (`email_blocklist`), which the owner fills by hand: the entries that may match this email. */
export interface EmailBlocklist {
  entriesFor(email: Email): Promise<BlocklistEntry[]>;
}
