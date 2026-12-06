// The command of the migration Job (ADR-019 items 14-17, 20, 21): `node scripts/migrate.ts` in the image,
// `pnpm db:migrate:<backend>` here. The runner of @bf/migrate applies the platform migrations, then this backend's own.
import { resolve } from 'node:path';
import { main } from '@bf/migrate';

await main(resolve(import.meta.dirname, '../migrations'));
