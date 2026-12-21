import { Module } from '@nestjs/common';
import { ShellModule } from '@bf/nest-bootstrap';
import { ActorContext } from './customer/actor.context.js';
import { CustomerModule } from './customer/customer.module.js';
import { SpotModule } from './spot/spot.module.js';

// The shell every backend runs (@bf/nest-bootstrap: logging, the health probe, tRPC under /api/trpc) and this backend's
// business modules (ADR-008 item 7). Every tRPC procedure gets the verified customer from ActorContext (ADR-031 item
// 31).
@Module({
  imports: [ShellModule.forRoot({ trpcContext: ActorContext }), CustomerModule, SpotModule],
})
export class AppModule {}
