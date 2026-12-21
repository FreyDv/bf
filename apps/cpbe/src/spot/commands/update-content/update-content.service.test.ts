import { describe, expect, it } from 'vitest';
import { ADMIN, OWNER } from '../../application/spot-ports.in-memory.js';
import { spotSteps } from '../../application/spot-steps.in-memory.js';

describe('UpdateSpotContentService', () => {
  it('B5: a photo of another installation is INVALID_MEDIA and the card stays', async () => {
    const s = spotSteps();
    const spotId = await s.plate('installed');
    const before = s.spots.rows.get(spotId)?.installation;
    const result = await s.updateContent(OWNER, spotId, {
      ...s.card(spotId),
      photoIds: [s.ids.next()],
    });
    expect(result._unsafeUnwrapErr().code).toBe('SPOT.INVALID_MEDIA');
    expect(s.spots.rows.get(spotId)?.installation).toBe(before);
  });

  it('B6: one photo twice is INVALID_MEDIA', async () => {
    const s = spotSteps();
    const spotId = await s.plate('installed');
    const card = s.card(spotId);
    const result = await s.updateContent(OWNER, spotId, {
      ...card,
      photoIds: [...card.photoIds, ...card.photoIds],
    });
    expect(result._unsafeUnwrapErr().code).toBe('SPOT.INVALID_MEDIA');
  });

  it('C4: an edit while pending withdraws the request and an approval of the old version is VERSION_CONFLICT', async () => {
    const s = spotSteps();
    const spotId = await s.plate('pending');
    const seen = s.version(spotId);
    expect((await s.updateContent(OWNER, spotId, s.card(spotId))).isOk()).toBe(true);
    expect(s.spots.rows.get(spotId)?.status).toBe('installed');
    expect(s.recorder.committed.at(-1)?.subject).toBe('SPOT.UPDATED.ACTIVATION_INVALIDATED');
    expect((await s.activate(ADMIN, spotId, seen))._unsafeUnwrapErr().code).toBe(
      'SPOT.VERSION_CONFLICT',
    );
  });

  it('D1, D2: a complete edit in ACTIVE is shown at once; removing the last photo is INCOMPLETE_CONTENT', async () => {
    const s = spotSteps();
    const spotId = await s.plate('active');
    expect(
      (await s.updateContent(OWNER, spotId, s.card(spotId, { description: 'Новое' }))).isOk(),
    ).toBe(true);
    expect(s.spots.rows.get(spotId)?.installation?.content.description).toBe('Новое');
    const empty = { ...s.card(spotId), photoIds: [] };
    expect((await s.updateContent(OWNER, spotId, empty))._unsafeUnwrapErr().code).toBe(
      'SPOT.INCOMPLETE_CONTENT',
    );
  });

  it('a card for a plate that is not on site is INVALID_TRANSITION when it names no photo', async () => {
    const s = spotSteps();
    const spotId = await s.plate('printed');
    const content = { name: null, description: 'x', findingInstructions: 'y', photoIds: [] };
    expect((await s.updateContent(OWNER, spotId, content))._unsafeUnwrapErr().code).toBe(
      'SPOT.INVALID_TRANSITION',
    );
  });
});
