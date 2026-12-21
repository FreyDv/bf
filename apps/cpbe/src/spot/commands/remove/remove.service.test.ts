import { describe, expect, it } from 'vitest';
import { ADMIN, OWNER } from '../../application/spot-ports.in-memory.js';
import { spotSteps } from '../../application/spot-steps.in-memory.js';

describe('RemoveSpotService', () => {
  it('E1, C6: removal while pending closes the installation and the request', async () => {
    const s = spotSteps();
    const spotId = await s.plate('pending');
    expect((await s.remove(OWNER, spotId)).isOk()).toBe(true);
    const row = s.spots.rows.get(spotId);
    expect(row?.status).toBe('removed');
    expect(row?.installation?.removedAt).toEqual(s.clock.now());
    expect((await s.activate(ADMIN, spotId))._unsafeUnwrapErr().code).toBe(
      'SPOT.INVALID_TRANSITION',
    );
  });

  it('F2: a repeated removal with the old version is VERSION_CONFLICT', async () => {
    const s = spotSteps();
    const spotId = await s.plate('active');
    const seen = s.version(spotId);
    await s.remove(OWNER, spotId, seen);
    expect((await s.remove(OWNER, spotId, seen))._unsafeUnwrapErr().code).toBe(
      'SPOT.VERSION_CONFLICT',
    );
  });
});
