import type { SpotReadPort, SpotSearch, SpotSearchPage } from './spot-read.port.js';

/**
 * The in-memory double of SpotReadPort (TST-5): it records the search and applies only the scope and the page, which is
 * what the handler decides; the filter itself is compiled and tested against Postgres (QRY-18).
 */
export class InMemorySpotRead implements SpotReadPort {
  readonly searches: SpotSearch[] = [];

  constructor(
    private readonly rows: () => readonly {
      id: string;
      ownerId: string;
      status: string;
      version: number;
    }[],
  ) {}

  search(search: SpotSearch): Promise<SpotSearchPage> {
    this.searches.push(search);
    const scoped = this.rows().filter(
      (r) => search.ownerId === null || r.ownerId === search.ownerId,
    );
    const items = scoped.slice(search.offset, search.offset + search.limit).map((r) => ({
      spotId: r.id,
      status: r.status as SpotSearchPage['items'][number]['status'],
      version: r.version,
      ownerId: r.ownerId,
      name: null,
    }));
    return Promise.resolve(search.total ? { items, total: scoped.length } : { items });
  }
}
