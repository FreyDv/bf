import { Inject, Injectable } from '@nestjs/common';
import type { SpotActor } from '../domain/spot-access.domain-service.js';
import { SPOT_ADMIN_ID } from '../spot.tokens.js';

/**
 * The actor of a command or query: the customer id the driving adapter took from the verified token (ADR-031 item
 * 31), never from the request body, and whether it is the configured administrator (Trust boundaries).
 */
@Injectable()
export class SpotActors {
  constructor(@Inject(SPOT_ADMIN_ID) private readonly adminId: string | null) {}

  of(customerId: string | null): SpotActor {
    if (customerId === null) throw new Error('spot needs the id of a signed-in customer');
    return { id: customerId, isAdmin: this.adminId !== null && customerId === this.adminId };
  }
}
