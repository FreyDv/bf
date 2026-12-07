import { Global, Module, type OnModuleInit } from '@nestjs/common';
import { DiscoveryModule, DiscoveryService } from '@nestjs/core';
import { CLOCK, DOMAIN_EVENT_RECORDER, ID_GENERATOR, TRANSACTION_MANAGER } from '@bf/database';
import type {
  Clock,
  DomainEventRecorder,
  IdGenerator,
  RequestContext,
  TransactionManager,
} from '@bf/kernel';
import { REQUEST_CONTEXT } from '@bf/logging';
import { CommandBus, QueryBus } from './infrastructure/command-bus.js';
import { CommandMetadataFactory } from './infrastructure/command-metadata.factory.js';
import { discoverHandlers } from './infrastructure/handler-discovery.js';
import { HandlerRegistry } from './infrastructure/handler-registry.js';
import { transactionMiddleware } from './infrastructure/transaction.middleware.js';

// A technical module (ADR-020, APP-8), the shell package @bf/command-bus: the bus a driving adapter sends commands and
// queries through. Global, so a business module injects CommandBus, QueryBus and CommandMetadataFactory directly.
@Global()
@Module({
  imports: [DiscoveryModule],
  providers: [
    HandlerRegistry,
    {
      provide: CommandBus,
      inject: [HandlerRegistry, TRANSACTION_MANAGER, DOMAIN_EVENT_RECORDER],
      useFactory: (
        registry: HandlerRegistry,
        transactions: TransactionManager,
        recorder: DomainEventRecorder,
      ) => new CommandBus(registry, [transactionMiddleware(transactions, recorder, registry)]),
    },
    {
      provide: QueryBus,
      inject: [HandlerRegistry],
      useFactory: (r: HandlerRegistry) => new QueryBus(r),
    },
    {
      provide: CommandMetadataFactory,
      inject: [ID_GENERATOR, CLOCK, REQUEST_CONTEXT],
      useFactory: (ids: IdGenerator, clock: Clock, context: RequestContext) =>
        new CommandMetadataFactory(ids, clock, context),
    },
  ],
  exports: [CommandBus, QueryBus, CommandMetadataFactory],
})
export class CommandBusModule implements OnModuleInit {
  constructor(
    private readonly discovery: DiscoveryService,
    private readonly registry: HandlerRegistry,
  ) {}

  onModuleInit(): void {
    discoverHandlers(this.discovery, this.registry);
  }
}
