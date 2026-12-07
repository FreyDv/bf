import type {
  Command,
  CommandHandler,
  DomainEvent,
  DomainEventHandler,
  Query,
  QueryHandler,
} from '@bf/kernel';

type Key = abstract new (...args: never[]) => unknown;

/** The handlers the bus found at startup: one per command and query class, any number per event. */
export class HandlerRegistry {
  private readonly commands = new Map<Key, CommandHandler<Command, unknown, unknown>>();
  private readonly queries = new Map<Key, QueryHandler<Query, unknown, unknown>>();
  private readonly events = new Map<string, DomainEventHandler[]>();

  addCommand(type: Key, handler: CommandHandler<Command, unknown, unknown>): void {
    if (this.commands.has(type))
      throw new Error(`two handlers for the command ${type.name} (APP-3)`);
    this.commands.set(type, handler);
  }

  addQuery(type: Key, handler: QueryHandler<Query, unknown, unknown>): void {
    if (this.queries.has(type)) throw new Error(`two handlers for the query ${type.name} (APP-3)`);
    this.queries.set(type, handler);
  }

  addEvent(aggregateType: string, name: string, handler: DomainEventHandler): void {
    const key = `${aggregateType}.${name}`;
    this.events.set(key, [...(this.events.get(key) ?? []), handler]);
  }

  command(command: Command): CommandHandler<Command, unknown, unknown> {
    const handler = this.commands.get(command.constructor as Key);
    if (handler === undefined)
      throw new Error(`no handler for the command ${command.constructor.name}`);
    return handler;
  }

  query(query: Query): QueryHandler<Query, unknown, unknown> {
    const handler = this.queries.get(query.constructor as Key);
    if (handler === undefined)
      throw new Error(`no handler for the query ${query.constructor.name}`);
    return handler;
  }

  eventHandlers(event: DomainEvent): readonly DomainEventHandler[] {
    return this.events.get(`${event.aggregateType}.${event.name}`) ?? [];
  }
}
