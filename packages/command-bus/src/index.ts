// The command bus of every backend (ADR-020, APP-8): the module, the buses and the metadata factory a driving adapter
// uses, the decorators that mark a handler, and the tokens of the ports the pipeline runs on.
export { CommandBusModule } from './command-bus.module.js';
export {
  CLOCK,
  DOMAIN_EVENT_RECORDER,
  ID_GENERATOR,
  TRANSACTION_MANAGER,
} from './command-bus.tokens.js';
export { CommandBus, QueryBus } from './infrastructure/command-bus.js';
export type { CommandMiddleware } from './infrastructure/command-bus.js';
export { CommandMetadataFactory } from './infrastructure/command-metadata.factory.js';
export type { CommandMetadataInput } from './infrastructure/command-metadata.factory.js';
export {
  CommandHandlerFor,
  OnDomainEvent,
  QueryHandlerFor,
} from './infrastructure/handler.decorators.js';
