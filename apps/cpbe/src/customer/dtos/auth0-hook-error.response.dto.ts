// The error bodies of the Auth0 webhooks (specs/customer-access, Interface contracts), built field by field (ADP-4):
// nothing of an error object or a request reaches the caller beyond these keys.

export interface HookRefusalResponse {
  readonly errorCode: string;
  readonly message: string;
}

export interface HookValidationResponse {
  readonly errorCode: 'VALIDATION';
  readonly errors: readonly { readonly path: string; readonly message: string }[];
}

export interface HookFailureResponse {
  readonly errorCode: 'UNAUTHORIZED' | 'INTERNAL';
}

/** 422: a business refusal; `message` is shown to the person by the Auth0 Action. */
export const hookRefusal = (error: { code: string; message: string }): HookRefusalResponse => ({
  errorCode: error.code,
  message: error.message,
});

/** 400: every problem of the body at once (ADP-8). */
export const hookValidation = (
  issues: readonly { path: readonly PropertyKey[]; message: string }[],
): HookValidationResponse => ({
  errorCode: 'VALIDATION',
  errors: issues.map((issue) => ({
    path: issue.path.map(String).join('.'),
    message: issue.message,
  })),
});
