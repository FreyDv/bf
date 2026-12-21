import { describe, expect, it } from 'vitest';
import { ADMIN, OWNER } from '../../application/spot-ports.in-memory.js';
import { spotSteps } from '../../application/spot-steps.in-memory.js';

describe('ConfirmSpotPrintedService', () => {
  it('moves a DRAFT to PRINTED for the administrator', async () => {
    const s = spotSteps();
    const spotId = await s.plate('draft');
    expect((await s.confirmPrinted(ADMIN, spotId))._unsafeUnwrap()).toEqual({ version: 2 });
    expect(s.spots.rows.get(spotId)?.status).toBe('printed');
  });

  it("is the administrator's: the owner is FORBIDDEN", async () => {
    const s = spotSteps();
    const spotId = await s.plate('draft');
    expect((await s.confirmPrinted(OWNER, spotId))._unsafeUnwrapErr().code).toBe('SPOT.FORBIDDEN');
  });

  it('A8: a second confirmation is INVALID_TRANSITION', async () => {
    const s = spotSteps();
    const spotId = await s.plate('printed');
    expect((await s.confirmPrinted(ADMIN, spotId))._unsafeUnwrapErr().code).toBe(
      'SPOT.INVALID_TRANSITION',
    );
  });
});
