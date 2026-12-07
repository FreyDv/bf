import type { JsonValue } from './logger.port.js';

export type JsonObject = { readonly [key: string]: JsonValue };

/** Where the aggregate is in this transaction; the middle token of a subject (ADR-020 item 11). */
export type Lifecycle = 'CREATED' | 'UPDATED' | 'DELETED';

/** The name of the state message; a business event never takes it (ADR-020 item 12). */
export const STATE = 'STATE';

/** One upper-case token of a subject: no `.`, no space, no `*` or `>`, compound words joined by `_` (ADR-020 item 12). */
export const SUBJECT_TOKEN = /^[A-Z][A-Z0-9_]*$/;

/**
 * What an aggregate hands over after a change (ADR-020 items 7, 8): the state message or a business event. Only the
 * aggregate's own facts; the id, time and request metadata are added by the recorder (DEP-6: no clock or randomness in
 * the domain).
 */
export interface AggregateEvent {
  readonly aggregateType: string;
  readonly aggregateId: string;
  readonly lifecycle: Lifecycle;
  /** `STATE` or the business event in the past tense (`PLACED`). */
  readonly name: string;
  /** The aggregate version this transaction produced. */
  readonly version: number;
  /**
   * Starts at 1 per subject; goes up only when a payload field is removed, renamed or changes its type. A new field
   * keeps the version (ADR-020 item 15, owner 2026-12-06).
   */
  readonly schemaVersion: number;
  /** Primitives only (DOM-V4); `aggregate_id` and `version` are always in it. */
  readonly payload: JsonObject;
}

/** An aggregate event as the outbox stores it (ADR-020 item 9, ADR-021 item 5). */
export interface DomainEvent extends AggregateEvent {
  readonly eventId: string;
  /** `<AGGREGATE>.<LIFECYCLE>.<EVENT>` (ADR-020 item 11). */
  readonly subject: string;
  readonly occurredAt: Date;
  readonly correlationId: string;
  readonly causationId: string | null;
  readonly userId: string | null;
}

export function subjectOf(
  event: Pick<AggregateEvent, 'aggregateType' | 'lifecycle' | 'name'>,
): string {
  return `${event.aggregateType}.${event.lifecycle}.${event.name}`;
}

/** Adds what the aggregate does not know: the event id, the time and the request metadata (ADR-021 item 5). */
export function toDomainEvent(
  event: AggregateEvent,
  stamp: {
    readonly eventId: string;
    readonly occurredAt: Date;
    readonly correlationId: string;
    readonly causationId: string | null;
    readonly userId: string | null;
  },
): DomainEvent {
  return { ...event, subject: subjectOf(event), ...stamp };
}

const stateKey = (event: AggregateEvent): string => `${event.aggregateType}/${event.aggregateId}`;

/**
 * One state message per aggregate per transaction (ADR-020 item 7): when an aggregate was saved twice, its state
 * messages merge into the last one - the latest state and version, every field any save changed, `CREATED` if the
 * transaction created it, `DELETED` if it deleted it. The merged message keeps the place of the last one, so no business
 * event of a later version precedes a state message of an earlier one. A business event of a later save of an aggregate
 * the transaction created is `CREATED.<EVENT>` like its state message (ADR-020 item 12); otherwise business events pass
 * unchanged.
 */
export function oneStateMessagePerAggregate(events: readonly DomainEvent[]): DomainEvent[] {
  const lastIndex = new Map<string, number>();
  const created = new Set<string>();
  events.forEach((event, index) => {
    if (event.lifecycle === 'CREATED') created.add(stateKey(event));
    if (event.name === STATE) lastIndex.set(stateKey(event), index);
  });

  const changed = new Map<string, Set<string>>();
  const out: DomainEvent[] = [];
  events.forEach((event, index) => {
    const key = stateKey(event);
    if (event.name !== STATE) {
      out.push(
        event.lifecycle === 'UPDATED' && created.has(key) ? relabel(event, 'CREATED') : event,
      );
      return;
    }
    const fields = changed.get(key) ?? new Set<string>();
    changed.set(key, fields);
    for (const field of (event.payload['changed'] as readonly string[] | undefined) ?? []) {
      fields.add(field);
    }
    if (index !== lastIndex.get(key)) return;

    const lifecycle: Lifecycle =
      event.lifecycle === 'DELETED' ? 'DELETED' : created.has(key) ? 'CREATED' : 'UPDATED';
    out.push(relabel({ ...event, payload: { ...event.payload, changed: [...fields] } }, lifecycle));
  });
  return out;
}

function relabel(event: DomainEvent, lifecycle: Lifecycle): DomainEvent {
  const next = { ...event, lifecycle };
  return { ...next, subject: subjectOf(next) };
}
