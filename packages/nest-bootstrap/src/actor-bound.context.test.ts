import 'reflect-metadata';
import type { ModuleRef } from '@nestjs/core';
import type { ContextOptions, TRPCContext } from 'nestjs-trpc';
import { describe, expect, it } from 'vitest';
import type { ActorBinding } from '@bf/logging';
import { actorBoundContext } from './actor-bound.context.js';

class Inner implements TRPCContext {
  constructor(private readonly value: Record<string, unknown>) {}
  create() {
    return this.value;
  }
}

const run = async (value: Record<string, unknown>) => {
  const bound: [string, string][] = [];
  const binding: ActorBinding = { bindActor: (id, source) => bound.push([id, source]) };
  const moduleRef = { get: () => new Inner(value) } as unknown as ModuleRef;
  const Context = actorBoundContext(Inner);
  const context = new Context(moduleRef, binding);
  const result = await context.create({} as ContextOptions);
  return { result, bound };
};

describe('actorBoundContext', () => {
  it('binds the actor the backend verified and passes its context through', async () => {
    const { result, bound } = await run({ actorId: 'c-1', actorSource: 'auth0', extra: 1 });
    expect(bound).toEqual([['c-1', 'auth0']]);
    expect(result).toEqual({ actorId: 'c-1', actorSource: 'auth0', extra: 1 });
  });

  it('binds nothing for a guest', async () => {
    const { bound } = await run({ actorId: null, actorSource: null });
    expect(bound).toEqual([]);
  });
});
