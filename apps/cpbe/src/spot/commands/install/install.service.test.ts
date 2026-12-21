import { describe, expect, it } from 'vitest';
import { OWNER, STRANGER } from '../../application/spot-ports.in-memory.js';
import { PLACE, spotSteps } from '../../application/spot-steps.in-memory.js';

describe('InstallSpotService', () => {
  it('B1: the owner installs a received plate with a new installation id and an empty card', async () => {
    const s = spotSteps();
    const spotId = await s.plate('printed');
    expect((await s.install(OWNER, spotId)).isOk()).toBe(true);
    const row = s.spots.rows.get(spotId);
    expect(row?.status).toBe('installed');
    expect(row?.installation?.content.isComplete).toBe(false);
  });

  it('A9: installing before the print is confirmed is INVALID_TRANSITION', async () => {
    const s = spotSteps();
    const spotId = await s.plate('draft');
    expect((await s.install(OWNER, spotId))._unsafeUnwrapErr().code).toBe(
      'SPOT.INVALID_TRANSITION',
    );
  });

  it('refuses coordinates out of range as INVALID_LOCATION before the transition', async () => {
    const s = spotSteps();
    const spotId = await s.plate('draft');
    const bad = { ...PLACE, latitude: 91 };
    expect((await s.install(OWNER, spotId, bad))._unsafeUnwrapErr().code).toBe(
      'SPOT.INVALID_LOCATION',
    );
  });

  it("G2: a stranger installing someone else's plate gets NOT_FOUND", async () => {
    const s = spotSteps();
    const spotId = await s.plate('printed');
    expect((await s.install(STRANGER, spotId))._unsafeUnwrapErr().code).toBe('SPOT.NOT_FOUND');
  });
});
