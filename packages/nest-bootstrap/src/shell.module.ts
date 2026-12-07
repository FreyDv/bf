import { Logger, Module } from '@nestjs/common';
import { TRPCModule } from 'nestjs-trpc';
import { CommandBusModule } from '@bf/command-bus';
import { DatabaseModule } from '@bf/database';
import { HealthModule } from '@bf/health';
import { LoggingModule } from '@bf/logging';
import { API_PREFIX } from './configure-app.js';

// What every backend runs besides its business modules (ADR-008 item 7): a backend's AppModule imports this and its
// own modules, nothing else of the shell.
@Module({
  // nestjs-trpc mounts with `app.use(basePath)` and ignores the global prefix, so the prefix is repeated here (ADR-027).
  // Without `logger` it writes its start lines through its own ConsoleLogger as plain text; Nest's Logger forwards to
  // the logger installed by `app.useLogger`, which is pino (ADR-016, LOG-3), and buffers until then.
  imports: [
    LoggingModule,
    HealthModule,
    // The backend's own database, the command transaction and the outbox (ADR-018, ADR-020); the pool opens on first
    // use, so the shell starts without DB_*.
    DatabaseModule,
    CommandBusModule,
    TRPCModule.forRoot({ basePath: `/${API_PREFIX}/trpc`, logger: new Logger() }),
  ],
})
export class ShellModule {}
