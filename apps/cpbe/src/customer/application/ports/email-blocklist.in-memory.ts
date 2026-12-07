import type { BlocklistEntry } from '../../domain/customer.types.js';
import type { Email } from '../../domain/value-objects/email.value-object.js';
import type { EmailBlocklist } from './email-blocklist.port.js';

/** The in-memory double of EmailBlocklist (TST-5): the test lists the entries. */
export class InMemoryEmailBlocklist implements EmailBlocklist {
  constructor(readonly entries: BlocklistEntry[] = []) {}

  entriesFor(email: Email): Promise<BlocklistEntry[]> {
    const entries = this.entries.filter(
      (entry) =>
        (entry.kind === 'address' && entry.value === email.value) ||
        (entry.kind === 'domain' && entry.value === email.domain),
    );
    return Promise.resolve(entries);
  }
}
