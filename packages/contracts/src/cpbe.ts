// The entry of the cpbe contract for cpfe (ADR-012): the router type, imported as a type and never run, and the client
// enums, which are values (QRY-20, ADR-014 item 3): they live in cpbe's dtos/ and cpfe bundles them from source.
import type { inferRouterInputs, inferRouterOutputs } from '@trpc/server';
import type { AppRouter } from './generated/cpbe/server';

export type { AppRouter };
export type RouterInputs = inferRouterInputs<AppRouter>;
export type RouterOutputs = inferRouterOutputs<AppRouter>;
export { SpotStatus, WriteOffReason } from '../../../apps/cpbe/src/spot/dtos/spot-status.enum';
