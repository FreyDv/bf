import { Logger, Module, type DynamicModule, type Type } from '@nestjs/common';
import { TRPCModule, type TRPCContext } from 'nestjs-trpc';
import { CommandBusModule } from '@bf/command-bus';
import { DatabaseModule } from '@bf/database';
import { HealthModule } from '@bf/health';
import { LoggingModule } from '@bf/logging';
import { actorBoundContext } from './actor-bound.context.js';
import { API_PREFIX } from './configure-app.js';

export interface ShellOptions {
  /**
   * The context every tRPC procedure gets, built per request (nestjs-trpc resolves the class from the backend's
   * providers): cpbe puts the verified customer there (ADR-031 item 31). Its `actorId` and `actorSource`, when both
   * are strings, are bound to the request by the shell. Without it a procedure gets no context.
   */
  readonly trpcContext?: Type<TRPCContext>;
}

// What every backend runs besides its business modules (ADR-008 item 7): a backend's AppModule imports
// `ShellModule.forRoot()` and its own modules, nothing else of the shell.
@Module({})
export class ShellModule {
  static forRoot(options: ShellOptions = {}): DynamicModule {
    const context =
      options.trpcContext === undefined ? undefined : actorBoundContext(options.trpcContext);
    return {
      module: ShellModule,
      providers: context === undefined ? [] : [context],
      // nestjs-trpc mounts with `app.use(basePath)` and ignores the global prefix, so the prefix is repeated here
      // (ADR-027). Without `logger` it writes its start lines through its own ConsoleLogger as plain text; Nest's Logger
      // forwards to the logger installed by `app.useLogger`, which is pino (ADR-016, LOG-3), and buffers until then.
      imports: [
        LoggingModule,
        HealthModule,
        // The backend's own database, the command transaction and the outbox (ADR-018, ADR-020); the pool opens on
        // first use, so the shell starts without DB_*.
        DatabaseModule,
        CommandBusModule,
        TRPCModule.forRoot({
          basePath: `/${API_PREFIX}/trpc`,
          logger: new Logger(),
          ...(context === undefined ? {} : { context }),
        }),
      ],
    };
  }
}
