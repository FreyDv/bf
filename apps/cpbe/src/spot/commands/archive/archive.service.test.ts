import { describe, expect, it } from 'vitest';
import { ADMIN, OWNER } from '../../application/spot-ports.in-memory.js';
import { spotSteps } from '../../application/spot-steps.in-memory.js';

describe('ArchiveSpotService', () => {
  it('E5: archiving a plate on site is INVALID_TRANSITION', async () => {
    const s = spotSteps();
    const spotId = await s.plate('active');
    expect((await s.archive(ADMIN, spotId))._unsafeUnwrapErr().code).toBe(
      'SPOT.INVALID_TRANSITION',
    );
  });

  it('E6: after removal the administrator archives for good and no command passes', async () => {
    const s = spotSteps();
    const spotId = await s.plate('removed');
    expect((await s.archive(ADMIN, spotId)).isOk()).toBe(true);
    expect((await s.reinstall(OWNER, spotId))._unsafeUnwrapErr().code).toBe(
      'SPOT.INVALID_TRANSITION',
    );
    expect((await s.archive(OWNER, spotId))._unsafeUnwrapErr().code).toBe('SPOT.FORBIDDEN');
  });
});
