import { describe, expect, it } from 'vitest';
import { OWNER } from '../../application/spot-ports.in-memory.js';
import { spotSteps } from '../../application/spot-steps.in-memory.js';

describe('DeactivateSpotService', () => {
  it('D3: the owner pauses an ACTIVE plate and keeps the installation', async () => {
    const s = spotSteps();
    const spotId = await s.plate('active');
    const installation = s.openInstallation(spotId);
    expect((await s.deactivate(OWNER, spotId)).isOk()).toBe(true);
    expect(s.spots.rows.get(spotId)?.status).toBe('inactive');
    expect(s.openInstallation(spotId)).toBe(installation);
  });
});
