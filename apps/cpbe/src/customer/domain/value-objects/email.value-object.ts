import { err, ok, type Result } from '@bf/kernel';
import { EmailInvalidError } from '../customer.errors.js';

const MAX_LENGTH = 254;

/**
 * An email as the customer module compares and stores it (DOM-V2): trimmed, lower case, at most 254 characters. Auth0
 * checks the format; this is only the simple rule that always holds (VAL-3, owner 2026-12-07): no whitespace, exactly
 * one `@`, a non-empty local part, a domain with at least one `.` and no empty label. Unicode passes as it is
 * (`иван@mail.ru`, `user@пример.рф`, punycode).
 */
export class Email {
  private constructor(readonly value: string) {}

  static create(raw: string): Result<Email, EmailInvalidError> {
    const value = raw.trim().toLowerCase();
    const [local, domain, ...rest] = value.split('@');
    const labels = domain?.split('.') ?? [];
    if (
      value.length === 0 ||
      value.length > MAX_LENGTH ||
      /\s/u.test(value) ||
      rest.length > 0 ||
      local === undefined ||
      local.length === 0 ||
      labels.length < 2 ||
      labels.some((label) => label.length === 0)
    ) {
      return err(new EmailInvalidError());
    }
    return ok(new Email(value));
  }

  /** The part after `@`: what a `domain` entry of the stop list is compared with, as a whole. */
  get domain(): string {
    return this.value.slice(this.value.indexOf('@') + 1);
  }
}
