import { describe, expect, it } from 'vitest';
import { OWNER } from '../../application/spot-ports.in-memory.js';
import { spotSteps } from '../../application/spot-steps.in-memory.js';

describe('SubmitSpotForActivationService', () => {
  it('B3: a card without a photo is INCOMPLETE_CONTENT and stays INSTALLED', async () => {
    const s = spotSteps();
    const spotId = await s.plate('printed');
    await s.install(OWNER, spotId);
    await s.updateContent(OWNER, spotId, {
      name: null,
      description: 'x',
      findingInstructions: 'y',
      photoIds: [],
    });
    expect((await s.submit(OWNER, spotId))._unsafeUnwrapErr().code).toBe('SPOT.INCOMPLETE_CONTENT');
    expect(s.spots.rows.get(spotId)?.status).toBe('installed');
  });

  it('C7: a second request with the old version is VERSION_CONFLICT, with the new one INVALID_TRANSITION', async () => {
    const s = spotSteps();
    const spotId = await s.plate('installed');
    const seen = s.version(spotId);
    expect((await s.submit(OWNER, spotId, seen)).isOk()).toBe(true);
    expect((await s.submit(OWNER, spotId, seen))._unsafeUnwrapErr().code).toBe(
      'SPOT.VERSION_CONFLICT',
    );
    expect((await s.submit(OWNER, spotId))._unsafeUnwrapErr().code).toBe('SPOT.INVALID_TRANSITION');
  });
});
