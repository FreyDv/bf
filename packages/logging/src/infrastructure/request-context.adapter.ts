import { AsyncLocalStorage } from 'node:async_hooks';
import type { RequestContext } from '@bf/kernel';

/**
 * One object per request, created by the middleware (ENF-5: per request, not a global value). The actor slots are
 * null until authentication (AUTH-3) binds them; ADR-031 items 12-14, 17 put the identity into the context from the
 * driving adapter.
 */
export interface RequestContextStore {
  readonly correlationId: string;
  actorId: string | null;
  actorSource: string | null;
}

/** Who the request acts for, set once the driving adapter has verified the caller (ADR-031 items 12, 31). */
export interface ActorBinding {
  bindActor(actorId: string, actorSource: string): void;
}

/**
 * The AsyncLocalStorage implementation of the kernel's read-only RequestContext. Outside `run` (startup, shutdown, a
 * future entry point that did not open a context) every field is null; a NATS consumer or a worker opens its own
 * context with the same `run` (ADR-016).
 */
export class AsyncLocalRequestContext implements RequestContext, ActorBinding {
  private readonly storage = new AsyncLocalStorage<RequestContextStore>();

  get correlationId(): string | null {
    return this.storage.getStore()?.correlationId ?? null;
  }

  get actorId(): string | null {
    return this.storage.getStore()?.actorId ?? null;
  }

  get actorSource(): string | null {
    return this.storage.getStore()?.actorSource ?? null;
  }

  /** Outside a request there is nothing to bind to; the call is then a no-op, never a global value (ENF-5). */
  bindActor(actorId: string, actorSource: string): void {
    const store = this.storage.getStore();
    if (store === undefined) return;
    store.actorId = actorId;
    store.actorSource = actorSource;
  }

  run<T>(store: RequestContextStore, fn: () => T): T {
    return this.storage.run(store, fn);
  }
}
