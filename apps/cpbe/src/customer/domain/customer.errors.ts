import type { ErrorCode } from '@bf/kernel';

// The business refusals of the customer module (ERR-1, ERR-2): a stable code, and the text Auth0 shows the person on
// the sign-up form or the login page (specs/customer-access, error table). No email or id in them: the message is the
// same for everyone and a code is all a log needs (ERR-6).
abstract class CustomerError {
  abstract readonly code: ErrorCode;
  abstract readonly message: string;
}

export class EmailInvalidError extends CustomerError {
  readonly code = 'CUSTOMER.EMAIL_INVALID';
  readonly message = 'Некорректный email.';
}

export class EmailTakenError extends CustomerError {
  readonly code = 'CUSTOMER.EMAIL_TAKEN';
  readonly message = 'Этот email уже зарегистрирован.';
}

export class EmailBlockedError extends CustomerError {
  readonly code = 'CUSTOMER.EMAIL_BLOCKED';
  readonly message = 'Регистрация с этим email недоступна.';
}

/** What a registration or a login can be refused with, after the request passed its DTO. */
export type EmailRefusal = EmailInvalidError | EmailTakenError | EmailBlockedError;
