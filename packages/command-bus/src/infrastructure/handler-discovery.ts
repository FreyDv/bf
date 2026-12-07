import 'reflect-metadata';
import type { DiscoveryService } from '@nestjs/core';
import type { CommandHandler, DomainEventHandler, QueryHandler } from '@bf/kernel';
import {
  COMMAND_HANDLER,
  DOMAIN_EVENT_HANDLER,
  QUERY_HANDLER,
  type DomainEventKey,
} from './handler.decorators.js';
import type { HandlerRegistry } from './handler-registry.js';

type Key = abstract new (...args: never[]) => unknown;

/** Fills the registry from the providers marked with the decorators, once, at startup. */
export function discoverHandlers(discovery: DiscoveryService, registry: HandlerRegistry): void {
  for (const wrapper of discovery.getProviders()) {
    const instance: unknown = wrapper.instance;
    const metatype: unknown = wrapper.metatype;
    if (instance === null || instance === undefined || typeof metatype !== 'function') continue;
    const command = Reflect.getMetadata(COMMAND_HANDLER, metatype) as Key | undefined;
    if (command !== undefined)
      registry.addCommand(command, instance as CommandHandler<never, unknown, unknown>);
    const query = Reflect.getMetadata(QUERY_HANDLER, metatype) as Key | undefined;
    if (query !== undefined)
      registry.addQuery(query, instance as QueryHandler<never, unknown, unknown>);
    const event = Reflect.getMetadata(DOMAIN_EVENT_HANDLER, metatype) as DomainEventKey | undefined;
    if (event !== undefined) {
      registry.addEvent(event.aggregateType, event.name, instance as DomainEventHandler);
    }
  }
}
