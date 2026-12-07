import { Inject, Injectable } from '@nestjs/common';
import { and, eq, or } from 'drizzle-orm';
import { DATABASE, type Database } from '@bf/database';
import type { EmailBlocklist } from '../application/ports/email-blocklist.port.js';
import type { BlocklistEntry } from '../domain/customer.types.js';
import type { Email } from '../domain/value-objects/email.value-object.js';
import { emailBlocklist } from './customer.persistence-model.js';

const KINDS = new Set<string>(['address', 'domain']);

/** The stop list in Postgres: only the entries for this address or its exact domain are read. */
@Injectable()
export class DrizzleEmailBlocklist implements EmailBlocklist {
  constructor(@Inject(DATABASE) private readonly database: Database) {}

  async entriesFor(email: Email): Promise<BlocklistEntry[]> {
    const rows = await this.database.executor
      .select({ kind: emailBlocklist.kind, value: emailBlocklist.value })
      .from(emailBlocklist)
      .where(
        or(
          and(eq(emailBlocklist.kind, 'address'), eq(emailBlocklist.value, email.value)),
          and(eq(emailBlocklist.kind, 'domain'), eq(emailBlocklist.value, email.domain)),
        ),
      );
    return rows.map((row) => {
      if (!KINDS.has(row.kind)) throw new Error('email_blocklist: unknown kind in the database');
      return { kind: row.kind as BlocklistEntry['kind'], value: row.value };
    });
  }
}
