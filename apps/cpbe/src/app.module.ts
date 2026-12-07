import { Module } from '@nestjs/common';
import { ShellModule } from '@bf/nest-bootstrap';
import { CustomerModule } from './customer/customer.module.js';

// The shell every backend runs (@bf/nest-bootstrap: logging, the health probe, tRPC under /api/trpc) and this backend's
// business modules (ADR-008 item 7).
@Module({ imports: [ShellModule, CustomerModule] })
export class AppModule {}
