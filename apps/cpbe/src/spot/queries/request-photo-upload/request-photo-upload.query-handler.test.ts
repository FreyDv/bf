import { describe, expect, it } from 'vitest';
import { ADMIN, OWNER, STRANGER } from '../../application/spot-ports.in-memory.js';
import { spotSteps } from '../../application/spot-steps.in-memory.js';
import { RequestSpotPhotoUpload } from './request-photo-upload.query.js';
import { RequestSpotPhotoUploadQueryHandler } from './request-photo-upload.query-handler.js';

const setup = () => {
  const s = spotSteps();
  const handler = new RequestSpotPhotoUploadQueryHandler(s.spots, s.photos, s.ids, s.actors);
  return {
    ...s,
    upload: (actor: string, spotId: string) =>
      handler.execute(new RequestSpotPhotoUpload(actor, spotId, 'image/jpeg', 1000)),
  };
};

describe('RequestSpotPhotoUploadQueryHandler', () => {
  it('gives the owner a link under the open installation and writes nothing', async () => {
    const s = setup();
    const spotId = await s.plate('installed');
    const version = s.version(spotId);
    const events = s.recorder.committed.length;
    const link = (await s.upload(OWNER, spotId))._unsafeUnwrap();
    expect(s.photos.uploads).toEqual([
      {
        installationId: s.openInstallation(spotId),
        photoId: link.photoId,
        contentType: 'image/jpeg',
        size: 1000,
      },
    ]);
    expect(s.version(spotId)).toBe(version);
    expect(s.recorder.committed).toHaveLength(events);
  });

  it('G11: a visitor gets NOT_FOUND and no link', async () => {
    const s = setup();
    const spotId = await s.plate('active');
    expect((await s.upload(STRANGER, spotId))._unsafeUnwrapErr().code).toBe('SPOT.NOT_FOUND');
    expect(s.photos.uploads).toEqual([]);
  });

  it('only on site: a printed plate is INVALID_TRANSITION', async () => {
    const s = setup();
    const spotId = await s.plate('printed');
    expect((await s.upload(ADMIN, spotId))._unsafeUnwrapErr().code).toBe('SPOT.INVALID_TRANSITION');
  });
});
