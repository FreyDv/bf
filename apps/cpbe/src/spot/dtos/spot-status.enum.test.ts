import { describe, expect, expectTypeOf, it } from 'vitest';
import * as domain from '../domain/spot.types.js';
import { SpotStatus, WriteOffReason } from './spot-status.enum.js';

// QRY-20: the client enum and the domain enum are two declarations of one list; this keeps them equal.
describe('the client enums of spot', () => {
  it('have the values of the domain enums', () => {
    expect(Object.entries(SpotStatus)).toEqual(Object.entries(domain.SpotStatus));
    expect(Object.entries(WriteOffReason)).toEqual(Object.entries(domain.WriteOffReason));
    expectTypeOf<`${SpotStatus}`>().toEqualTypeOf<`${domain.SpotStatus}`>();
    expectTypeOf<`${WriteOffReason}`>().toEqualTypeOf<`${domain.WriteOffReason}`>();
  });
});
