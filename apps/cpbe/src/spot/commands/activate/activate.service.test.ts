import { describe, expect, it } from 'vitest';
import { ADMIN, OWNER } from '../../application/spot-ports.in-memory.js';
import { spotSteps } from '../../application/spot-steps.in-memory.js';

describe('ActivateSpotService', () => {
  it('C1: the administrator approves and the plate is ACTIVE', async () => {
    const s = spotSteps();
    const spotId = await s.plate('pending');
    expect((await s.activate(ADMIN, spotId)).isOk()).toBe(true);
    expect(s.spots.rows.get(spotId)?.status).toBe('active');
  });

  it('G3: an owner approving their own plate is FORBIDDEN', async () => {
    const s = spotSteps();
    const spotId = await s.plate('pending');
    expect((await s.activate(OWNER, spotId))._unsafeUnwrapErr().code).toBe('SPOT.FORBIDDEN');
  });

  it('G4: an administrator who owns the plate both submits and approves', async () => {
    const s = spotSteps();
    const created = (await s.create(ADMIN, ADMIN, s.ids.next()))._unsafeUnwrap();
    await s.confirmPrinted(ADMIN, created.spotId);
    await s.install(ADMIN, created.spotId);
    await s.updateContent(ADMIN, created.spotId, s.card(created.spotId));
    expect((await s.submit(ADMIN, created.spotId)).isOk()).toBe(true);
    expect((await s.activate(ADMIN, created.spotId)).isOk()).toBe(true);
  });

  it('F1: a write between read and save is VERSION_CONFLICT and writes nothing', async () => {
    const s = spotSteps();
    const spotId = await s.plate('pending');
    const v = s.version(spotId);
    const events = s.recorder.committed.length;
    const save = s.spots.save.bind(s.spots);
    s.spots.save = (spot) => {
      s.spots.bumpVersion(spot.id);
      return save(spot);
    };
    expect((await s.activate(ADMIN, spotId, v))._unsafeUnwrapErr().code).toBe(
      'SPOT.VERSION_CONFLICT',
    );
    expect(s.recorder.committed).toHaveLength(events);
    expect(s.transactions.rollbacks).toBeGreaterThan(0);
  });
});
