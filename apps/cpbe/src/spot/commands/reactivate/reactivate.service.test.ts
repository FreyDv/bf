import { describe, expect, it } from 'vitest';
import { ADMIN, OWNER } from '../../application/spot-ports.in-memory.js';
import { spotSteps } from '../../application/spot-steps.in-memory.js';

describe('ReactivateSpotService', () => {
  it('D6: the owner may not end a pause: FORBIDDEN', async () => {
    const s = spotSteps();
    const spotId = await s.plate('inactive');
    expect((await s.reactivate(OWNER, spotId))._unsafeUnwrapErr().code).toBe('SPOT.FORBIDDEN');
  });

  it('D4, D5: a card made incomplete on pause blocks the administrator until it is complete again', async () => {
    const s = spotSteps();
    const spotId = await s.plate('inactive');
    const partial = { ...s.card(spotId), photoIds: [] };
    expect((await s.updateContent(OWNER, spotId, partial)).isOk()).toBe(true);
    expect((await s.reactivate(ADMIN, spotId))._unsafeUnwrapErr().code).toBe(
      'SPOT.INCOMPLETE_CONTENT',
    );
    await s.updateContent(OWNER, spotId, s.card(spotId));
    expect((await s.reactivate(ADMIN, spotId)).isOk()).toBe(true);
  });
});
