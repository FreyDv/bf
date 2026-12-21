import { describe, expect, it } from 'vitest';
import { ADMIN, OWNER, STRANGER } from '../../application/spot-ports.in-memory.js';
import { spotSteps } from '../../application/spot-steps.in-memory.js';

const REQUEST = '00000000-0000-4000-b000-000000000001';

describe('CreateSpotService', () => {
  it('A1: the administrator issues a DRAFT, version 1, with one CREATED state message and an audit row', async () => {
    const s = spotSteps();
    const created = (await s.create(ADMIN, OWNER, REQUEST))._unsafeUnwrap();

    expect(created.version).toBe(1);
    expect(s.spots.rows.get(created.spotId)).toMatchObject({
      status: 'draft',
      ownerId: OWNER,
      installation: null,
    });
    expect(s.recorder.committed.map((e) => e.subject)).toEqual(['SPOT.CREATED.STATE']);
    expect(s.spots.audit).toMatchObject([
      { operation: 'create', actorId: ADMIN, version: 1, reason: null },
    ]);
  });

  it('A2: a repeated request id returns the same plate and creates nothing', async () => {
    const s = spotSteps();
    const first = (await s.create(ADMIN, OWNER, REQUEST))._unsafeUnwrap();
    const second = (await s.create(ADMIN, OWNER, REQUEST))._unsafeUnwrap();

    expect(second).toEqual({ spotId: first.spotId, version: 1 });
    expect(s.spots.rows.size).toBe(1);
    expect(s.spots.locks).toEqual([`${ADMIN}:${REQUEST}`, `${ADMIN}:${REQUEST}`]);
  });

  it('A3: the same request id for another owner is REQUEST_CONFLICT', async () => {
    const s = spotSteps();
    await s.create(ADMIN, OWNER, REQUEST);
    expect((await s.create(ADMIN, STRANGER, REQUEST))._unsafeUnwrapErr().code).toBe(
      'SPOT.REQUEST_CONFLICT',
    );
  });

  it('G1: a customer who is not the administrator is FORBIDDEN', async () => {
    const s = spotSteps();
    expect((await s.create(OWNER, OWNER, REQUEST))._unsafeUnwrapErr().code).toBe('SPOT.FORBIDDEN');
    expect(s.spots.rows.size).toBe(0);
  });

  it('G7: without SPOT_ADMIN_CUSTOMER_ID nobody is the administrator', async () => {
    const s = spotSteps({ adminId: null });
    expect((await s.create(ADMIN, OWNER, REQUEST))._unsafeUnwrapErr().code).toBe('SPOT.FORBIDDEN');
  });
});
