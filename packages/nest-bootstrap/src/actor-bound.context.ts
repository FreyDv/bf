import { Inject, Injectable, type Type } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import type { ContextOptions, TRPCContext } from 'nestjs-trpc';
import { ACTOR_BINDING, type ActorBinding } from '@bf/logging';

/**
 * Wraps a backend's tRPC context (ADR-031 items 12, 31): the backend says who the caller is (`actorId`, `actorSource`),
 * the shell binds it to the request, so logs and command metadata carry it. A business module never writes the request
 * context itself; it only answers who the caller is.
 */
export function actorBoundContext(inner: Type<TRPCContext>): Type<TRPCContext> {
  @Injectable()
  class ActorBoundContext implements TRPCContext {
    constructor(
      private readonly moduleRef: ModuleRef,
      @Inject(ACTOR_BINDING) private readonly binding: ActorBinding,
    ) {}

    async create(options: ContextOptions): Promise<Record<string, unknown>> {
      const context = await this.moduleRef.get(inner, { strict: false }).create(options);
      const { actorId, actorSource } = context;
      if (typeof actorId === 'string' && typeof actorSource === 'string') {
        this.binding.bindActor(actorId, actorSource);
      }
      return context;
    }
  }
  return ActorBoundContext;
}
