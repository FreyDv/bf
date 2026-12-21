import { Op, defineFilter, oneOf, relation, str, uuid } from '@bf/query-filter/core';
import { SpotStatus } from '../../dtos/spot-status.enum.js';

/** The open installation of a plate: its name is searched as a substring (QRY-21). */
export const spotInstallationFilter = defineFilter({
  name: str(Op.Text),
});

/** What `spot.search` filters by (Interface contracts): owner, status and the name of the open installation. */
export const spotSearchFilter = defineFilter({
  ownerId: uuid(Op.eq),
  status: oneOf(SpotStatus, Op.eq, Op.in),
  installation: relation.one(spotInstallationFilter),
});

export type SpotSearchFilterSpec = typeof spotSearchFilter;
