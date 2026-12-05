import { Logger, Module } from '@nestjs/common';
import { TRPCModule } from 'nestjs-trpc';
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
    TRPCModule.forRoot({ basePath: `/${API_PREFIX}/trpc`, logger: new Logger() }),
  ],
})
export class ShellModule {}
