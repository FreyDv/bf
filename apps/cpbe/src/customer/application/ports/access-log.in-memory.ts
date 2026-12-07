import type { AccessLog, AccessLogEntry } from './access-log.port.js';

/** The in-memory double of AccessLog (TST-5). */
export class InMemoryAccessLog implements AccessLog {
  readonly entries: AccessLogEntry[] = [];

  has(eventId: string): Promise<boolean> {
    return Promise.resolve(this.entries.some((entry) => entry.eventId === eventId));
  }

  async append(entry: AccessLogEntry): Promise<void> {
    if (await this.has(entry.eventId)) throw new Error(`duplicate access event ${entry.eventId}`);
    this.entries.push(entry);
  }

  removeOf(customerId: string): Promise<void> {
    const kept = this.entries.filter((entry) => entry.customerId !== customerId);
    this.entries.splice(0, this.entries.length, ...kept);
    return Promise.resolve();
  }

  removeOccurredBefore(cutoff: Date): Promise<void> {
    const kept = this.entries.filter((entry) => entry.occurredAt >= cutoff);
    this.entries.splice(0, this.entries.length, ...kept);
    return Promise.resolve();
  }
}
