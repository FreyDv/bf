import { describe, expect, it } from 'vitest';
import { ADMIN, OWNER } from '../../application/spot-ports.in-memory.js';
import { spotSteps } from '../../application/spot-steps.in-memory.js';

describe('RejectSpotActivationService', () => {
  it('C2: the administrator rejects with a reason kept in the audit log, not in the event', async () => {
    const s = spotSteps();
    const spotId = await s.plate('pending');
    expect((await s.reject(ADMIN, spotId, '  Фото размыто ')).isOk()).toBe(true);
    expect(s.spots.rows.get(spotId)?.status).toBe('installed');
    expect(s.spots.audit.at(-1)).toMatchObject({
      operation: 'rejectActivation',
      reason: 'Фото размыто',
    });
    expect(JSON.stringify(s.recorder.committed)).not.toContain('Фото размыто');
    expect((await s.submit(OWNER, spotId)).isOk()).toBe(true);
  });

  it('C3: a blank reason is INVALID_REASON and the request stays', async () => {
    const s = spotSteps();
    const spotId = await s.plate('pending');
    expect((await s.reject(ADMIN, spotId, '   '))._unsafeUnwrapErr().code).toBe(
      'SPOT.INVALID_REASON',
    );
    expect(s.spots.rows.get(spotId)?.status).toBe('pending_activation');
  });
});
