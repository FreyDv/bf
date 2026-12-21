import { describe, expect, it } from 'vitest';
import { ADMIN, OWNER, STRANGER } from '../../application/spot-ports.in-memory.js';
import { spotSteps } from '../../application/spot-steps.in-memory.js';
import { SearchSpots } from './search-spots.query.js';
import { SearchSpotsQueryHandler } from './search-spots.query-handler.js';

const PAGE = { limit: 20, offset: 0, total: true };

const setup = () => {
  const s = spotSteps();
  const handler = new SearchSpotsQueryHandler(s.read, s.actors);
  return {
    ...s,
    search: (actor: string, filter?: SearchSpots['filter']) =>
      handler.execute(new SearchSpots(actor, filter, [], PAGE)),
  };
};

describe('SearchSpotsQueryHandler', () => {
  it('scopes the owner to their plates and the administrator to all, outside the filter', async () => {
    const s = setup();
    await s.plate('draft');
    await s.create(ADMIN, STRANGER, s.ids.next());
    expect((await s.search(OWNER))._unsafeUnwrap().total).toBe(1);
    expect((await s.search(ADMIN))._unsafeUnwrap().total).toBe(2);
    expect(s.read.searches.map((q) => q.ownerId)).toEqual([OWNER, null]);
  });

  it('G1, G5: a customer without plates, filtering by another owner, gets an empty list and total 0', async () => {
    const s = setup();
    await s.plate('draft');
    const page = (
      await s.search(STRANGER, { ownerId: { operator: 'eq', value: OWNER } })
    )._unsafeUnwrap();
    expect(page).toEqual({ items: [], total: 0 });
    expect(s.read.searches[0]?.ownerId).toBe(STRANGER);
  });
});
