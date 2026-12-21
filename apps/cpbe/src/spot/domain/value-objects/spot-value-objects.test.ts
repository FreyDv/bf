import { describe, expect, it } from 'vitest';
import { SpotContent } from './spot-content.value-object.js';
import { SpotLocation } from './spot-location.value-object.js';

const PHOTO = '00000000-0000-4000-8000-0000000000f1';

describe('SpotLocation', () => {
  it.each([
    [90, 180],
    [-90, -180],
    [0, 0],
  ])('B7: accepts %d, %d', (latitude, longitude) => {
    expect(SpotLocation.create({ latitude, longitude, address: null }).isOk()).toBe(true);
  });

  it.each([
    [90.0001, 0],
    [0, -180.5],
    [Number.NaN, 0],
    [0, Number.POSITIVE_INFINITY],
  ])('refuses %d, %d as INVALID_LOCATION', (latitude, longitude) => {
    const result = SpotLocation.create({ latitude, longitude, address: null });
    expect(result._unsafeUnwrapErr().code).toBe('SPOT.INVALID_LOCATION');
  });

  it('trims the address and stores a blank one as null', () => {
    expect(
      SpotLocation.create({ latitude: 1, longitude: 2, address: '  ул. Мира 1 ' })._unsafeUnwrap()
        .address,
    ).toBe('ул. Мира 1');
    expect(
      SpotLocation.create({ latitude: 1, longitude: 2, address: '   ' })._unsafeUnwrap().address,
    ).toBeNull();
  });
});

describe('SpotContent', () => {
  const raw = {
    name: ' Вход ',
    description: ' Текст ',
    findingInstructions: '',
    photoIds: [PHOTO],
  };

  it('trims texts and turns an empty one into null', () => {
    const content = SpotContent.create(raw)._unsafeUnwrap();
    expect(content).toMatchObject({
      name: 'Вход',
      description: 'Текст',
      findingInstructions: null,
    });
    expect(content.isComplete).toBe(false);
  });

  it('B6: the same photo twice is INVALID_MEDIA', () => {
    const result = SpotContent.create({ ...raw, photoIds: [PHOTO, PHOTO] });
    expect(result._unsafeUnwrapErr().code).toBe('SPOT.INVALID_MEDIA');
  });

  it('is complete with a description, instructions and a photo, without a name', () => {
    const content = SpotContent.create({
      ...raw,
      name: null,
      findingInstructions: 'Слева',
    })._unsafeUnwrap();
    expect(content.isComplete).toBe(true);
  });

  it('starts empty and incomplete', () => {
    expect(SpotContent.empty().isComplete).toBe(false);
    expect(SpotContent.empty().photoIds).toEqual([]);
  });
});
