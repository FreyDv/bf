import { describe, expect, it } from 'vitest';
import { ADMIN, OWNER } from '../../application/spot-ports.in-memory.js';
import { spotSteps } from '../../application/spot-steps.in-memory.js';
import { WriteOffReason } from '../../domain/spot.types.js';
import { ViewSpot } from './view-spot.query.js';
import { ViewSpotQueryHandler } from './view-spot.query-handler.js';

const setup = () => {
  const s = spotSteps();
  const handler = new ViewSpotQueryHandler(s.spots, s.photos);
  return { ...s, view: (spotId: string) => handler.execute(new ViewSpot(spotId)) };
};

describe('ViewSpotQueryHandler', () => {
  it('C1: an ACTIVE card is open with its photo links, without owner, status or version', async () => {
    const s = setup();
    const spotId = await s.plate('active');
    const view = (await s.view(spotId))._unsafeUnwrap();
    expect(view).toMatchObject({
      available: true,
      description: 'У входа',
      findingInstructions: 'Слева',
    });
    expect(Object.keys(view).sort()).toEqual(
      ['available', 'description', 'findingInstructions', 'location', 'name', 'photos'].sort(),
    );
    expect(view.available && view.photos).toHaveLength(1);
  });

  it.each(['draft', 'printed', 'installed', 'pending', 'inactive', 'removed'] as const)(
    'G6, acceptance: a %s plate answers only { available: false }',
    async (point) => {
      const s = setup();
      const spotId = await s.plate(point);
      expect((await s.view(spotId))._unsafeUnwrap()).toEqual({ available: false });
    },
  );

  it('G6, acceptance: an archived and an unknown plate answer the same', async () => {
    const s = setup();
    const spotId = await s.plate('active');
    await s.writeOff(ADMIN, spotId, WriteOffReason.Lost);
    expect((await s.view(spotId))._unsafeUnwrap()).toEqual({ available: false });
    expect((await s.view(s.ids.next()))._unsafeUnwrap()).toEqual({ available: false });
  });

  it('G12: a photo file that is gone is left out and the card still opens', async () => {
    const s = setup();
    const spotId = await s.plate('active');
    s.photos.uploaded.clear();
    expect((await s.view(spotId))._unsafeUnwrap()).toMatchObject({ available: true, photos: [] });
  });

  it('acceptance: after a move the QR shows only the new place once approved', async () => {
    const s = setup();
    const spotId = await s.plate('active');
    await s.remove(OWNER, spotId);
    expect((await s.view(spotId))._unsafeUnwrap()).toEqual({ available: false });
    await s.reinstall(OWNER, spotId, { latitude: 1, longitude: 2, address: 'B' });
    await s.updateContent(OWNER, spotId, s.card(spotId, { description: 'Место B' }));
    await s.submit(OWNER, spotId);
    expect((await s.view(spotId))._unsafeUnwrap()).toEqual({ available: false });
    await s.activate(ADMIN, spotId);
    expect((await s.view(spotId))._unsafeUnwrap()).toMatchObject({
      available: true,
      description: 'Место B',
      location: { latitude: 1, longitude: 2, address: 'B' },
    });
  });
});
