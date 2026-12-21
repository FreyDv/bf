import 'reflect-metadata';
import type { AnyCommand, AnyQuery } from '@bf/kernel';

type Type<T> = abstract new (...args: never[]) => T;

export const COMMAND_HANDLER = Symbol('COMMAND_HANDLER');
export const QUERY_HANDLER = Symbol('QUERY_HANDLER');
export const DOMAIN_EVENT_HANDLER = Symbol('DOMAIN_EVENT_HANDLER');

export interface DomainEventKey {
  readonly aggregateType: string;
  readonly name: string;
}

/** Marks a provider as the one handler of a command class (APP-3); the bus finds it at startup. */
export function CommandHandlerFor(command: Type<AnyCommand>): ClassDecorator {
  return (target) => Reflect.defineMetadata(COMMAND_HANDLER, command, target);
}

/** Marks a provider as the one handler of a query class. */
export function QueryHandlerFor(query: Type<AnyQuery>): ClassDecorator {
  return (target) => Reflect.defineMetadata(QUERY_HANDLER, query, target);
}

/** Marks a provider as an in-process reaction to one event of an aggregate (`STATE` included, APP-13). */
export function OnDomainEvent(aggregateType: string, name: string): ClassDecorator {
  return (target) => Reflect.defineMetadata(DOMAIN_EVENT_HANDLER, { aggregateType, name }, target);
}
