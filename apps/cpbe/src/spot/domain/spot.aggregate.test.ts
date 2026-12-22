import type { Result } from '@bf/kernel';
import { describe, expect, it } from 'vitest';
import { Spot } from './spot.aggregate.js';
import { SpotStatus, WriteOffReason } from './spot.types.js';
import { SpotContent, type SpotContentProps } from './value-objects/spot-content.value-object.js';
import { SpotLocation } from './value-objects/spot-location.value-object.js';

const SPOT = '00000000-0000-4000-8000-000000000001';
const OWNER = '00000000-0000-4000-8000-0000000000aa';
const INST_A = '00000000-0000-4000-8000-00000000000a';
const INST_B = '00000000-0000-4000-8000-00000000000b';
const PHOTO = '00000000-0000-4000-8000-0000000000f1';
const T0 = new Date('2026-12-20T10:00:00.000Z');
const T1 = new Date('2026-12-20T11:00:00.000Z');
const T2 = new Date('2026-12-20T12:00:00.000Z');
const T3 = new Date('2026-12-20T13:00:00.000Z');

const location = (latitude = 50.45, longitude = 30.52, address: string | null = null) =>
  SpotLocation.create({ latitude, longitude, address })._unsafeUnwrap();
const content = (patch: Partial<SpotContentProps> = {}) =>
  SpotContent.create({
    name: null,
    description: 'У входа',
    findingInstructions: 'Слева от двери',
    photoIds: [PHOTO],
    ...patch,
  })._unsafeUnwrap();
const ok = (result: Result<void, unknown>) => expect(result.isOk()).toBe(true);

/** A spot brought to `status` through the real transitions, events pulled; on site it has a complete card. */
function inState(status: SpotStatus): Spot {
  const spot = Spot.create(SPOT, OWNER, T0);
  const steps: Partial<Record<SpotStatus, () => void>> = {
    [SpotStatus.Printed]: () => ok(spot.confirmPrinted(T0)),
    [SpotStatus.Installed]: () => {
      ok(spot.install(INST_A, location(), T1));
      ok(spot.updateContent(content()));
    },
    [SpotStatus.PendingActivation]: () => ok(spot.submitForActivation()),
    [SpotStatus.Active]: () => ok(spot.activate()),
    [SpotStatus.Inactive]: () => ok(spot.deactivate()),
  };
  const path: Record<SpotStatus, SpotStatus[]> = {
    [SpotStatus.Draft]: [],
    [SpotStatus.Printed]: [SpotStatus.Printed],
    [SpotStatus.Installed]: [SpotStatus.Printed, SpotStatus.Installed],
    [SpotStatus.PendingActivation]: [
      SpotStatus.Printed,
      SpotStatus.Installed,
      SpotStatus.PendingActivation,
    ],
    [SpotStatus.Active]: [
      SpotStatus.Printed,
      SpotStatus.Installed,
      SpotStatus.PendingActivation,
      SpotStatus.Active,
    ],
    [SpotStatus.Inactive]: [
      SpotStatus.Printed,
      SpotStatus.Installed,
      SpotStatus.PendingActivation,
      SpotStatus.Active,
      SpotStatus.Inactive,
    ],
    [SpotStatus.Removed]: [SpotStatus.Printed, SpotStatus.Installed],
    [SpotStatus.Archived]: [],
  };
  for (const step of path[status]) steps[step]?.();
  if (status === SpotStatus.Removed) ok(spot.remove(T2));
  if (status === SpotStatus.Archived) ok(spot.archive());
  spot.pullEvents();
  expect(spot.status).toBe(status);
  return spot;
}

const names = (spot: Spot) => spot.pullEvents().map((e) => `${e.lifecycle}.${e.name}`);

describe('Spot: the full matrix (Acceptance: 104 cells)', () => {
  const S = SpotStatus;
  const columns = [
    S.Draft,
    S.Printed,
    S.Installed,
    S.PendingActivation,
    S.Active,
    S.Inactive,
    S.Removed,
    S.Archived,
  ] as const;
  const x = null;
  const same = 'same' as const;
  type Cell = SpotStatus | typeof same | null;
  const commands: [string, (spot: Spot) => Result<void, { code: string }>, Cell[]][] = [
    ['confirmPrinted', (s) => s.confirmPrinted(T3), [S.Printed, x, x, x, x, x, x, x]],
    ['install', (s) => s.install(INST_B, location(), T3), [x, S.Installed, x, x, x, x, x, x]],
    [
      'updateContent',
      (s) => s.updateContent(content({ name: 'Вход' })),
      [x, x, same, S.Installed, same, same, x, x],
    ],
    [
      'correctLocation',
      (s) => s.correctLocation(location(1, 2)),
      [x, x, same, S.Installed, same, same, x, x],
    ],
    [
      'submitForActivation',
      (s) => s.submitForActivation(),
      [x, x, S.PendingActivation, x, x, x, x, x],
    ],
    ['rejectActivation', (s) => s.rejectActivation('Нет фото'), [x, x, x, S.Installed, x, x, x, x]],
    ['activate', (s) => s.activate(), [x, x, x, S.Active, x, x, x, x]],
    ['deactivate', (s) => s.deactivate(), [x, x, x, x, S.Inactive, x, x, x]],
    ['reactivate', (s) => s.reactivate(), [x, x, x, x, x, S.Active, x, x]],
    ['remove', (s) => s.remove(T3), [x, x, S.Removed, S.Removed, S.Removed, S.Removed, x, x]],
    ['reinstall', (s) => s.reinstall(INST_B, location(), T3), [x, x, x, x, x, x, S.Installed, x]],
    ['archive', (s) => s.archive(), [S.Archived, S.Archived, x, x, x, x, S.Archived, x]],
    [
      'writeOff',
      (s) => s.writeOff(WriteOffReason.Lost, T3),
      [x, S.Archived, S.Archived, S.Archived, S.Archived, S.Archived, S.Archived, x],
    ],
  ];

  const cells = commands.flatMap(([name, run, row]) =>
    columns.map((from, i) => ({ name, run, from, to: row[i] as Cell })),
  );

  it('has 104 cells', () => expect(cells).toHaveLength(104));

  it.each(cells)('$name from $from -> $to', ({ run, from, to }) => {
    const spot = inState(from);
    const version = spot.version;
    const installation = spot.installation;
    const result = run(spot);
    if (to === null) {
      expect(result._unsafeUnwrapErr().code).toBe('SPOT.INVALID_TRANSITION');
      expect(spot.status).toBe(from);
      expect(spot.installation).toBe(installation);
      expect(spot.pullEvents()).toEqual([]);
      expect(spot.version).toBe(version);
    } else {
      expect(result.isOk()).toBe(true);
      expect(spot.status).toBe(to === same ? from : to);
      expect(spot.pullEvents().length).toBeGreaterThan(0);
      expect(spot.version).toBe(version + 1);
    }
  });
});

describe('Spot: issue and print', () => {
  it('A1: a new plate is a DRAFT without installation or card, said once in CREATED.STATE', () => {
    const spot = Spot.create(SPOT, OWNER, T0);
    expect(spot.status).toBe(SpotStatus.Draft);
    expect(spot.installation).toBeNull();
    const events = spot.pullEvents();
    expect(events.map((e) => `${e.lifecycle}.${e.name}`)).toEqual(['CREATED.STATE']);
    expect(events[0]?.version).toBe(1);
    expect(events[0]?.payload['state']).toEqual({
      id: SPOT,
      ownerId: OWNER,
      status: 'draft',
      printedAt: null,
      createdAt: T0.toISOString(),
      installation: null,
    });
  });

  it('confirms the print with its time and PRINTED without fields of its own', () => {
    const spot = inState(SpotStatus.Draft);
    ok(spot.confirmPrinted(T1));
    expect(spot.printedAt).toEqual(T1);
    const events = spot.pullEvents();
    expect(events.map((e) => e.name)).toEqual(['STATE', 'PRINTED']);
    expect(events[0]?.payload['changed']).toEqual(['printedAt', 'status']);
    expect(Object.keys(events[1]?.payload ?? {}).sort()).toEqual(['aggregate_id', 'version']);
  });

  it('A9: installing before the print is confirmed is refused', () => {
    expect(inState(SpotStatus.Draft).install(INST_A, location(), T1)._unsafeUnwrapErr().code).toBe(
      'SPOT.INVALID_TRANSITION',
    );
  });

  it('A6: a draft spoiled by the printer goes to the archive with a null print time', () => {
    const spot = inState(SpotStatus.Draft);
    ok(spot.archive());
    expect(names(spot)).toEqual(['UPDATED.STATE', 'UPDATED.ARCHIVED']);
    expect(spot.printedAt).toBeNull();
  });
});

describe('Spot: installation and card', () => {
  it('B1: the first installation opens with an empty card and INSTALLED carries its id and time', () => {
    const spot = inState(SpotStatus.Printed);
    ok(spot.install(INST_A, location(), T1));
    expect(spot.openInstallation?.content).toEqual(SpotContent.empty());
    expect(spot.isVisible).toBe(false);
    const events = spot.pullEvents();
    expect(events.map((e) => e.name)).toEqual(['STATE', 'INSTALLED']);
    expect(events[1]?.payload).toMatchObject({
      installationId: INST_A,
      installedAt: T1.toISOString(),
    });
    expect(events[0]?.payload['state']).toMatchObject({
      installation: { id: INST_A, installedAt: T1.toISOString(), removedAt: null },
    });
  });

  it('B2: a partial card is accepted while INSTALLED', () => {
    const spot = inState(SpotStatus.Printed);
    ok(spot.install(INST_A, location(), T1));
    ok(spot.updateContent(content({ photoIds: [], findingInstructions: null })));
  });

  it.each([
    ['without a photo', { photoIds: [] }],
    ['without a description', { description: null }],
    ['without instructions', { findingInstructions: null }],
    ['with a blank description', { description: '   ' }],
    ['with blank instructions', { findingInstructions: ' \n ' }],
  ])('B3: a request %s is INCOMPLETE_CONTENT and stays INSTALLED', (_, patch) => {
    const spot = inState(SpotStatus.Printed);
    ok(spot.install(INST_A, location(), T1));
    ok(spot.updateContent(content(patch)));
    spot.pullEvents();
    expect(spot.submitForActivation()._unsafeUnwrapErr().code).toBe('SPOT.INCOMPLETE_CONTENT');
    expect(spot.status).toBe(SpotStatus.Installed);
    expect(spot.pullEvents()).toEqual([]);
  });

  it('B4: a request without name and address is accepted', () => {
    const spot = inState(SpotStatus.Installed);
    ok(spot.submitForActivation());
    expect(spot.status).toBe(SpotStatus.PendingActivation);
  });

  it('B8: correcting the coordinates keeps the installation and its card', () => {
    const spot = inState(SpotStatus.Installed);
    ok(spot.correctLocation(location(10, 20, 'ул. Новая')));
    expect(spot.openInstallation?.id).toBe(INST_A);
    expect(spot.openInstallation?.location.latitude).toBe(10);
    expect(spot.openInstallation?.content.description).toBe('У входа');
    expect(names(spot)).toEqual(['UPDATED.STATE', 'UPDATED.LOCATION_CORRECTED']);
  });

  it('a text edit in INSTALLED changes only "installation" and carries no text', () => {
    const spot = inState(SpotStatus.Installed);
    ok(spot.updateContent(content({ description: 'Секретный текст' })));
    const events = spot.pullEvents();
    expect(events[0]?.payload['changed']).toEqual(['installation']);
    expect(JSON.stringify(events)).not.toContain('Секретный текст');
    expect(JSON.stringify(events)).not.toContain('50.45');
  });
});

describe('Spot: approval', () => {
  it('C1: approval makes the card visible', () => {
    const spot = inState(SpotStatus.PendingActivation);
    ok(spot.activate());
    expect(spot.isVisible).toBe(true);
    expect(names(spot)).toEqual(['UPDATED.STATE', 'UPDATED.ACTIVATED']);
  });

  it('C2: a rejection returns to INSTALLED with the card intact, keeps the reason in the event, allows a new request', () => {
    const spot = inState(SpotStatus.PendingActivation);
    ok(spot.rejectActivation('  Фото размыто '));
    expect(spot.status).toBe(SpotStatus.Installed);
    expect(spot.pullEvents().at(-1)).toMatchObject({
      name: 'ACTIVATION_REJECTED',
      payload: { installationId: INST_A, reason: 'Фото размыто' },
    });
    expect(spot.openInstallation?.content.isComplete).toBe(true);
    ok(spot.submitForActivation());
  });

  it('C3: a blank reason is refused before the transition and changes nothing', () => {
    const spot = inState(SpotStatus.PendingActivation);
    expect(spot.rejectActivation('   ')._unsafeUnwrapErr().code).toBe('SPOT.INVALID_REASON');
    expect(spot.status).toBe(SpotStatus.PendingActivation);
    expect(spot.pullEvents()).toEqual([]);
  });

  it.each([
    ['updateContent', (s: Spot) => s.updateContent(content({ name: 'X' })), 'CONTENT_UPDATED'],
    ['correctLocation', (s: Spot) => s.correctLocation(location(1, 1)), 'LOCATION_CORRECTED'],
  ])('C4, C5: %s while pending withdraws the request', (_, run, event) => {
    const spot = inState(SpotStatus.PendingActivation);
    ok(run(spot));
    expect(spot.status).toBe(SpotStatus.Installed);
    const events = spot.pullEvents();
    expect(events.map((e) => e.name)).toEqual(['STATE', event, 'ACTIVATION_INVALIDATED']);
    expect(events[0]?.payload['changed']).toEqual(['installation', 'status']);
    expect(events[2]?.payload).toMatchObject({ installationId: INST_A });
  });

  it('C5: saving the same card while pending still withdraws the request', () => {
    const spot = inState(SpotStatus.PendingActivation);
    ok(spot.updateContent(content()));
    expect(spot.status).toBe(SpotStatus.Installed);
  });

  it('C6: removal while pending closes the request without ACTIVATION_INVALIDATED', () => {
    const spot = inState(SpotStatus.PendingActivation);
    ok(spot.remove(T3));
    expect(names(spot)).toEqual(['UPDATED.STATE', 'UPDATED.REMOVED']);
    expect(spot.activate()._unsafeUnwrapErr().code).toBe('SPOT.INVALID_TRANSITION');
  });

  it('C7: a second request is INVALID_TRANSITION', () => {
    const spot = inState(SpotStatus.PendingActivation);
    expect(spot.submitForActivation()._unsafeUnwrapErr().code).toBe('SPOT.INVALID_TRANSITION');
  });
});

describe('Spot: on show and paused', () => {
  it('D1: a complete edit in ACTIVE stays ACTIVE', () => {
    const spot = inState(SpotStatus.Active);
    ok(spot.updateContent(content({ description: 'Новое' })));
    expect(spot.status).toBe(SpotStatus.Active);
    expect(spot.openInstallation?.content.description).toBe('Новое');
  });

  it.each([
    ['the last photo', { photoIds: [] }],
    ['the instructions', { findingInstructions: null }],
  ])('D2: removing %s in ACTIVE is INCOMPLETE_CONTENT and the old card stays', (_, patch) => {
    const spot = inState(SpotStatus.Active);
    const before = spot.openInstallation;
    expect(spot.updateContent(content(patch))._unsafeUnwrapErr().code).toBe(
      'SPOT.INCOMPLETE_CONTENT',
    );
    expect(spot.openInstallation).toBe(before);
    expect(spot.pullEvents()).toEqual([]);
  });

  it('D3, D4, D5: a pause keeps the installation, allows a partial card and refuses to resume it', () => {
    const spot = inState(SpotStatus.Active);
    ok(spot.deactivate());
    expect(spot.isVisible).toBe(false);
    expect(spot.openInstallation?.id).toBe(INST_A);
    ok(spot.updateContent(content({ photoIds: [] })));
    spot.pullEvents();
    expect(spot.reactivate()._unsafeUnwrapErr().code).toBe('SPOT.INCOMPLETE_CONTENT');
    expect(spot.status).toBe(SpotStatus.Inactive);
    ok(spot.updateContent(content()));
    ok(spot.reactivate());
    expect(spot.isVisible).toBe(true);
  });
});

describe('Spot: removal, move, loss', () => {
  it('E1: removal closes the installation at the command time and says so in REMOVED', () => {
    const spot = inState(SpotStatus.Active);
    ok(spot.remove(T3));
    expect(spot.openInstallation).toBeNull();
    expect(spot.installation?.removedAt).toEqual(T3);
    expect(spot.isVisible).toBe(false);
    const events = spot.pullEvents();
    expect(events[1]?.payload).toMatchObject({
      installationId: INST_A,
      removedAt: T3.toISOString(),
    });
  });

  it('E2, E3, acceptance: a move keeps the UUID, opens a new installation with an empty card and needs approval', () => {
    const spot = inState(SpotStatus.Active);
    ok(spot.remove(T2));
    ok(spot.reinstall(INST_B, location(1, 2), T3));
    expect(spot.id).toBe(SPOT);
    expect(spot.openInstallation?.id).toBe(INST_B);
    expect(spot.openInstallation?.content).toEqual(SpotContent.empty());
    expect(spot.status).toBe(SpotStatus.Installed);
    expect(spot.isVisible).toBe(false);
    const events = spot.pullEvents();
    expect(events.map((e) => e.name)).toEqual(['STATE', 'REMOVED', 'REINSTALLED']);
    expect(events[2]?.payload).toMatchObject({
      installationId: INST_B,
      installedAt: T3.toISOString(),
    });
  });

  it('E5: archiving a plate on site is INVALID_TRANSITION', () => {
    expect(inState(SpotStatus.Active).archive()._unsafeUnwrapErr().code).toBe(
      'SPOT.INVALID_TRANSITION',
    );
  });

  it('E6: an archived plate keeps its last installation readable and accepts no command', () => {
    const spot = inState(SpotStatus.Removed);
    ok(spot.archive());
    expect(spot.installation?.id).toBe(INST_A);
  });

  it('E7, acceptance: writing off an ACTIVE plate closes the installation and records the reason', () => {
    const spot = inState(SpotStatus.Active);
    ok(spot.writeOff(WriteOffReason.Destroyed, T3));
    expect(spot.status).toBe(SpotStatus.Archived);
    expect(spot.installation?.removedAt).toEqual(T3);
    const events = spot.pullEvents();
    expect(events.map((e) => e.name)).toEqual(['STATE', 'WRITTEN_OFF']);
    expect(events[1]?.payload).toMatchObject({
      reason: 'destroyed',
      installationId: INST_A,
      removedAt: T3.toISOString(),
    });
  });

  it('E8: writing off a printed plate that was never installed carries null installation fields', () => {
    const spot = inState(SpotStatus.Printed);
    ok(spot.writeOff(WriteOffReason.Lost, T3));
    expect(spot.pullEvents()[1]?.payload).toMatchObject({ installationId: null, removedAt: null });
  });

  it('E8: writing off a removed plate keeps the time of its removal', () => {
    const spot = inState(SpotStatus.Removed);
    ok(spot.writeOff(WriteOffReason.Lost, T3));
    expect(spot.pullEvents()[1]?.payload).toMatchObject({
      installationId: INST_A,
      removedAt: T2.toISOString(),
    });
  });
});

describe('Spot: failures', () => {
  it('F6: a server clock behind the installation throws on removal', () => {
    const spot = inState(SpotStatus.Installed);
    expect(() => spot.remove(T0)).toThrow(/removed before it was installed/);
  });

  it('F6: an installation before the previous removal throws', () => {
    const spot = inState(SpotStatus.Removed);
    expect(() => spot.reinstall(INST_B, location(), T1)).toThrow(/before the previous removal/);
  });

  const base = {
    id: SPOT,
    version: 3,
    ownerId: OWNER,
    printedAt: T0,
    createdAt: T0,
    installation: null,
  };
  const open = () => inState(SpotStatus.Installed).installation;

  it.each([
    ['a draft with a print time', { status: SpotStatus.Draft }],
    ['a printed plate without a print time', { status: SpotStatus.Printed, printedAt: null }],
    ['an installed plate without an installation', { status: SpotStatus.Installed }],
    ['a removed plate without an installation', { status: SpotStatus.Removed }],
  ])('F5: restoring %s throws', (_, patch) => {
    expect(() => Spot.restore({ ...base, ...patch })).toThrow();
  });

  it('F5: an ACTIVE plate with an incomplete card does not restore', () => {
    const spot = inState(SpotStatus.Printed);
    ok(spot.install(INST_A, location(), T1));
    expect(() =>
      Spot.restore({ ...base, status: SpotStatus.Active, installation: spot.installation }),
    ).toThrow(/complete/);
  });

  it('a removed plate whose installation is still open does not restore', () => {
    expect(() =>
      Spot.restore({ ...base, status: SpotStatus.Removed, installation: open() }),
    ).toThrow(/closed installation/);
  });

  it('acceptance: an archive from DRAFT with no print time restores', () => {
    const spot = Spot.restore({ ...base, printedAt: null, status: SpotStatus.Archived });
    expect(spot.status).toBe(SpotStatus.Archived);
    expect(spot.pullEvents()).toEqual([]);
  });
});
