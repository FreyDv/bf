import { Query } from '@bf/kernel';

/** Who sent a request: the bearer token of cpfe, as the driving adapter read it (ADR-031 item 31). */
export class IdentifyCustomer extends Query<string | null> {
  constructor(readonly accessToken: string) {
    super();
  }
}
