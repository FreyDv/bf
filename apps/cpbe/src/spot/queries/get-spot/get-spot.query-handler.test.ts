import { describe, expect, it } from 'vitest';
import { ADMIN, OWNER, STRANGER } from '../../application/spot-ports.in-memory.js';
import { spotSteps } from '../../application/spot-steps.in-memory.js';
import { GetSpot } from './get-spot.query.js';
import { GetSpotQueryHandler } from './get-spot.query-handler.js';

const setup = () => {
  const s = spotSteps();
  const handler = new GetSpotQueryHandler(s.spots, s.actors);
  return {
    ...s,
    get: (actor: string, spotId: string) => handler.execute(new GetSpot(actor, spotId)),
  };
};

describe('GetSpotQueryHandler', () => {
  it('acceptance: a new DRAFT has no installation and no card', async () => {
    const s = setup();
    const spotId = await s.plate('draft');
    expect((await s.get(OWNER, spotId))._unsafeUnwrap()).toMatchObject({
      status: 'draft',
      version: 1,
      printedAt: null,
      installation: null,
      content: null,
    });
  });

  it('shows the open installation and its card to the owner and the administrator', async () => {
    const s = setup();
    const spotId = await s.plate('active');
    for (const actor of [OWNER, ADMIN]) {
      const details = (await s.get(actor, spotId))._unsafeUnwrap();
      expect(details.installation?.installationId).toBe(s.openInstallation(spotId));
      expect(details.content?.description).toBe('У входа');
    }
  });

  it("G2: someone else's plate and an unknown one are both NOT_FOUND", async () => {
    const s = setup();
    const spotId = await s.plate('active');
    expect((await s.get(STRANGER, spotId))._unsafeUnwrapErr().code).toBe('SPOT.NOT_FOUND');
    expect((await s.get(STRANGER, s.ids.next()))._unsafeUnwrapErr().code).toBe('SPOT.NOT_FOUND');
  });

  it('a removed plate has no open installation to show', async () => {
    const s = setup();
    const spotId = await s.plate('removed');
    expect((await s.get(OWNER, spotId))._unsafeUnwrap()).toMatchObject({
      installation: null,
      content: null,
    });
  });
});
