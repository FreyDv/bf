import type { ErrorCode } from '@bf/kernel';

// The business refusals of the spot module (ERR-1, ERR-2; specs/spot-lifecycle, Algorithms 4): a stable code the
// driving adapter maps to its transport, and a short text for the operator. No ids or card text in them (ERR-6).
abstract class SpotError {
  abstract readonly code: ErrorCode;
  abstract readonly message: string;
}

/** The plate exists and is visible, but the role may not run this operation. */
export class SpotForbiddenError extends SpotError {
  readonly code = 'SPOT.FORBIDDEN';
  readonly message = 'Операция недоступна для вашей роли.';
}

/** Unknown, or outside the caller's scope: the answer does not tell the two apart. */
export class SpotNotFoundError extends SpotError {
  readonly code = 'SPOT.NOT_FOUND';
  readonly message = 'Точка не найдена.';
}

/** The caller acted on a version that is no longer the stored one. */
export class SpotVersionConflictError extends SpotError {
  readonly code = 'SPOT.VERSION_CONFLICT';
  readonly message = 'Точка изменилась. Обновите страницу.';
}

export class SpotInvalidTransitionError extends SpotError {
  readonly code = 'SPOT.INVALID_TRANSITION';
  readonly message = 'Операция недоступна в текущем состоянии точки.';
}

export class SpotInvalidLocationError extends SpotError {
  readonly code = 'SPOT.INVALID_LOCATION';
  readonly message = 'Координаты вне допустимых пределов.';
}

export class SpotInvalidMediaError extends SpotError {
  readonly code = 'SPOT.INVALID_MEDIA';
  readonly message = 'Фото не подходит к этой установке или указано дважды.';
}

export class SpotIncompleteContentError extends SpotError {
  readonly code = 'SPOT.INCOMPLETE_CONTENT';
  readonly message = 'Нужны описание, инструкция и хотя бы одно фото.';
}

/** The same creation key came back for another owner. */
export class SpotRequestConflictError extends SpotError {
  readonly code = 'SPOT.REQUEST_CONFLICT';
  readonly message = 'Этот запрос уже выпустил табличку для другого владельца.';
}

export class SpotInvalidReasonError extends SpotError {
  readonly code = 'SPOT.INVALID_REASON';
  readonly message = 'Укажите причину отказа.';
}

/** Every refusal of the module; a use case narrows it to the ones it can return. */
export type SpotRefusal =
  | SpotForbiddenError
  | SpotNotFoundError
  | SpotVersionConflictError
  | SpotInvalidTransitionError
  | SpotInvalidLocationError
  | SpotInvalidMediaError
  | SpotIncompleteContentError
  | SpotRequestConflictError
  | SpotInvalidReasonError;
