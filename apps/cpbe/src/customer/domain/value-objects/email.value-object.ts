import { err, ok, type Result } from '@bf/kernel';
import { EmailInvalidError } from '../customer.errors.js';

const MAX_LENGTH = 254;

/**
 * An email as the customer module compares and stores it (DOM-V2): trimmed, lower case, at most 254 characters, one
 * `@` with something on both sides. Only the always-true shape is checked here (VAL-3); the full format is the request
 * DTO's (z.email), so the two never disagree on a valid address.
 */
export class Email {
  private constructor(readonly value: string) {}

  static create(raw: string): Result<Email, EmailInvalidError> {
    const value = raw.trim().toLowerCase();
    const at = value.indexOf('@');
    if (
      value.length === 0 ||
      value.length > MAX_LENGTH ||
      at < 1 ||
      at !== value.lastIndexOf('@') ||
      at === value.length - 1
    ) {
      return err(new EmailInvalidError());
    }
    return ok(new Email(value));
  }

  /** The part after `@`: what a `domain` entry of the stop list is compared with, as a whole. */
  get domain(): string {
    return this.value.slice(this.value.indexOf('@') + 1);
  }

  equals(other: Email): boolean {
    return this.value === other.value;
  }
}
