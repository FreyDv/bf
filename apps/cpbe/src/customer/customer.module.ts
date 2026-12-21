import { Module } from '@nestjs/common';
import { ActorContext } from './actor.context.js';
import { Auth0HookGuard } from './auth0-hook.guard.js';
import { CompleteRegistrationController } from './commands/complete-registration/complete-registration.controller.js';
import { CompleteRegistrationService } from './commands/complete-registration/complete-registration.service.js';
import { RecordLoginController } from './commands/record-login/record-login.controller.js';
import { RecordLoginService } from './commands/record-login/record-login.service.js';
import { StartRegistrationController } from './commands/start-registration/start-registration.controller.js';
import { StartRegistrationService } from './commands/start-registration/start-registration.service.js';
import {
  ACCESS_LOG,
  ACCESS_TOKEN_VERIFIER,
  AUTH0_HOOK_SECRET,
  CUSTOMER_DIRECTORY,
  CUSTOMER_REPOSITORY,
  EMAIL_BLOCKLIST,
} from './customer.tokens.js';
import { DrizzleAccessLog } from './infrastructure/access-log.adapter.js';
import {
  Auth0AccessTokenVerifier,
  auth0TokenSettings,
} from './infrastructure/auth0-access-token.adapter.js';
import { DrizzleCustomerDirectory } from './infrastructure/customer-directory.adapter.js';
import { DrizzleCustomerRepository } from './infrastructure/customer.repository.js';
import { DrizzleEmailBlocklist } from './infrastructure/email-blocklist.adapter.js';
import { IdentifyCustomerQueryHandler } from './queries/identify-customer/identify-customer.query-handler.js';

/** Reads the webhook secret once, at startup: an empty one stops cpbe (specs/customer-access, Config & flags). */
export function auth0HookSecret(env: NodeJS.ProcessEnv = process.env): string {
  const secret = env['CPBE_AUTH0_HOOK_SECRET'] ?? '';
  if (secret.trim() === '') {
    throw new Error('CPBE_AUTH0_HOOK_SECRET is empty: the Auth0 webhooks cannot be authenticated');
  }
  return secret;
}

// The customers of checkpoints: registration and login through the Auth0 webhooks (specs/customer-access, ADR-031
// items 33, 34), and who a tRPC request comes from (ActorContext, item 31). The bus finds the handlers by their
// decorator; the adapters are bound to the ports here (DEP-4).
@Module({
  controllers: [StartRegistrationController, CompleteRegistrationController, RecordLoginController],
  providers: [
    StartRegistrationService,
    CompleteRegistrationService,
    RecordLoginService,
    { provide: CUSTOMER_REPOSITORY, useClass: DrizzleCustomerRepository },
    { provide: EMAIL_BLOCKLIST, useClass: DrizzleEmailBlocklist },
    { provide: ACCESS_LOG, useClass: DrizzleAccessLog },
    { provide: AUTH0_HOOK_SECRET, useFactory: () => auth0HookSecret() },
    Auth0HookGuard,
    IdentifyCustomerQueryHandler,
    ActorContext,
    { provide: CUSTOMER_DIRECTORY, useClass: DrizzleCustomerDirectory },
    {
      provide: ACCESS_TOKEN_VERIFIER,
      useFactory: () => new Auth0AccessTokenVerifier(auth0TokenSettings()),
    },
  ],
})
export class CustomerModule {}
