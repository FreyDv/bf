import type { AggregateEvent, DomainEvent } from './domain-event.js';

/**
 * Collects the events of the current transaction (ADR-020 items 8, 9): the repository passes what `pullEvents`
 * returned after it saved an aggregate; the bus takes the ones not yet handed to in-process handlers (APP-13).
 */
export interface DomainEventRecorder {
  record(events: readonly AggregateEvent[]): void;
  takeUnpublished(): readonly DomainEvent[];
}
