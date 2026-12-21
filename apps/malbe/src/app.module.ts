import { Module } from '@nestjs/common';
import { ShellModule } from '@bf/nest-bootstrap';

// The shell every backend runs (@bf/nest-bootstrap: logging, the health probe, tRPC under /api/trpc) and this backend's
// business modules, of which there are none yet (ADR-008 item 7).
@Module({ imports: [ShellModule.forRoot()] })
export class AppModule {}
