import {
  STATE,
  SUBJECT_TOKEN,
  type AggregateEvent,
  type JsonObject,
  type Lifecycle,
} from './domain-event.js';

interface RecordedBusinessEvent {
  readonly name: string;
  readonly schemaVersion: number;
  readonly payload: JsonObject;
}

/**
 * The base of every aggregate root (ENF-4, ADR-020 items 6-8). A subclass changes a field only through `change`, which
 * assigns and remembers the field, so no public setter exists (DOM-E3); a business event goes through `record`. The
 * repository calls `pullEvents` once per save: it returns the state message and the business events of the change and
 * advances `version` by one, so the version stored with the row is the one the events carry (DOM-EV1).
 */
export abstract class AggregateRoot<Props extends object> {
  readonly #id: string;
  readonly #props: Props;
  #version: number;
  #created: boolean;
  #deleted = false;
  readonly #changed = new Set<string>();
  #events: RecordedBusinessEvent[] = [];

  /**
   * `version` is 0 for an aggregate created now (`created` true) and the stored version when the repository rebuilds
   * one. The subclass validates `props` before calling this (DOM-E3).
   */
  protected constructor(id: string, props: Props, version: number, created: boolean) {
    if (!Number.isInteger(version) || version < 0) {
      throw new Error(`aggregate version must be a non-negative integer, got ${version}`);
    }
    this.#id = id;
    this.#props = props;
    this.#version = version;
    this.#created = created;
  }

  /** The first token of every subject of this aggregate, in the singular (`ORDER_ITEM`, ADR-020 item 11). */
  protected abstract get aggregateType(): string;

  /** The whitelist of primitives the state message carries (ADP-4, DOM-V4). */
  protected abstract state(): JsonObject;

  /** The schema version of this aggregate's state message (see AggregateEvent.schemaVersion). */
  protected get stateSchemaVersion(): number {
    return 1;
  }

  get id(): string {
    return this.#id;
  }

  get version(): number {
    return this.#version;
  }

  protected get props(): Readonly<Props> {
    return this.#props;
  }

  /** Assigns and remembers the field for the state message; an equal value changes nothing (ADR-020 item 6). */
  protected change<K extends keyof Props & string>(field: K, value: Props[K]): void {
    this.assertNotDeleted();
    if (Object.is(this.#props[field], value)) return;
    this.#props[field] = value;
    this.#changed.add(field);
  }

  /** A business event in the past tense; `STATE` is the state message's name and is refused (ADR-020 item 12). */
  protected record(name: string, payload: JsonObject = {}, schemaVersion = 1): void {
    if (!SUBJECT_TOKEN.test(name)) {
      throw new Error(`event name must be an upper-case subject token, got "${name}"`);
    }
    if (name === STATE) {
      throw new Error('STATE is the state message; a business event needs a name of its own');
    }
    if (!Number.isInteger(schemaVersion) || schemaVersion < 1) {
      throw new Error(`schema version must be a positive integer, got ${schemaVersion}`);
    }
    this.#events.push({ name, schemaVersion, payload });
  }

  /** The aggregate is removed in this transaction; its state message is `DELETED` with the last state. */
  protected markDeleted(): void {
    this.assertNotDeleted();
    this.#deleted = true;
  }

  get isDeleted(): boolean {
    return this.#deleted;
  }

  /**
   * The invariants of the whole aggregate, checked before every save (DOM-E3): `pullEvents` calls it first, so an
   * invalid aggregate never reaches the repository's write. Throws on a violation (a bug, VAL-1); no-op by default.
   */
  protected validate(): void {}

  /**
   * Events of the change since the last pull; empty when nothing happened. Advances `version` by one otherwise. The
   * repository calls it once per save, before it writes, so `validate` guards the write.
   */
  pullEvents(): AggregateEvent[] {
    this.validate();
    const stateChanged = this.#created || this.#deleted || this.#changed.size > 0;
    if (!stateChanged && this.#events.length === 0) return [];

    if (!SUBJECT_TOKEN.test(this.aggregateType)) {
      throw new Error(
        `aggregate type must be an upper-case subject token, got "${this.aggregateType}"`,
      );
    }
    const version = this.#version + 1;
    const lifecycle: Lifecycle = this.#deleted ? 'DELETED' : this.#created ? 'CREATED' : 'UPDATED';
    const state = this.state();
    const envelope = { aggregate_id: this.#id, version };
    const out: AggregateEvent[] = [];
    if (stateChanged) {
      const changed = lifecycle === 'CREATED' ? Object.keys(state) : [...this.#changed];
      out.push({
        aggregateType: this.aggregateType,
        aggregateId: this.#id,
        lifecycle,
        name: STATE,
        version,
        schemaVersion: this.stateSchemaVersion,
        payload: { ...envelope, changed, state },
      });
    }
    for (const event of this.#events) {
      out.push({
        aggregateType: this.aggregateType,
        aggregateId: this.#id,
        lifecycle,
        name: event.name,
        version,
        schemaVersion: event.schemaVersion,
        payload: { ...event.payload, ...envelope },
      });
    }

    this.#version = version;
    this.#created = false;
    this.#changed.clear();
    this.#events = [];
    return out;
  }

  private assertNotDeleted(): void {
    if (this.#deleted) throw new Error(`${this.aggregateType} ${this.#id} is deleted`);
  }
}
