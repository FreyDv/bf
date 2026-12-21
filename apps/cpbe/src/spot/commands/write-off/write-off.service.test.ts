import { describe, expect, it } from 'vitest';
import { ADMIN, OWNER, STRANGER } from '../../application/spot-ports.in-memory.js';
import { spotSteps } from '../../application/spot-steps.in-memory.js';

import { WriteOffReason } from '../../domain/spot.types.js';

describe('WriteOffSpotService', () => {
  it('E7: writing off an ACTIVE plate closes it in one commit with the reason in the log and the event', async () => {
    const s = spotSteps();
    const spotId = await s.plate('active');
    expect((await s.writeOff(ADMIN, spotId, WriteOffReason.Destroyed)).isOk()).toBe(true);
    expect(s.spots.rows.get(spotId)?.status).toBe('archived');
    expect(s.spots.audit.at(-1)).toMatchObject({ operation: 'writeOff', reason: 'destroyed' });
    expect(s.recorder.committed.at(-1)).toMatchObject({
      subject: 'SPOT.UPDATED.WRITTEN_OFF',
      payload: { reason: 'destroyed' },
    });
  });

  it('E9: the owner may not write off: FORBIDDEN', async () => {
    const s = spotSteps();
    const spotId = await s.plate('active');
    expect((await s.writeOff(OWNER, spotId, WriteOffReason.Lost))._unsafeUnwrapErr().code).toBe(
      'SPOT.FORBIDDEN',
    );
  });

  it('E10, acceptance: from DRAFT it is refused, and after a write-off no command passes', async () => {
    const s = spotSteps();
    const draft = await s.plate('draft');
    expect((await s.writeOff(ADMIN, draft, WriteOffReason.Lost))._unsafeUnwrapErr().code).toBe(
      'SPOT.INVALID_TRANSITION',
    );
    const gone = await s.plate('printed');
    await s.writeOff(ADMIN, gone, WriteOffReason.Lost);
    expect((await s.install(ADMIN, gone))._unsafeUnwrapErr().code).toBe('SPOT.INVALID_TRANSITION');
    expect((await s.writeOff(ADMIN, gone, WriteOffReason.Lost))._unsafeUnwrapErr().code).toBe(
      'SPOT.INVALID_TRANSITION',
    );
  });

  it('G1: a customer with no role and no plates gets NOT_FOUND', async () => {
    const s = spotSteps();
    const spotId = await s.plate('active');
    expect((await s.writeOff(STRANGER, spotId, WriteOffReason.Lost))._unsafeUnwrapErr().code).toBe(
      'SPOT.NOT_FOUND',
    );
  });
});
