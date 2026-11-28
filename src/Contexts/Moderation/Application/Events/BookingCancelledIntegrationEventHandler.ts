import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { BookingCancelledIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { AccountWatch } from '@Contexts/Moderation/Domain/AccountWatch/AccountWatch';
import { IAccountWatchRepository } from '@Contexts/Moderation/Domain/AccountWatch/Ports/IAccountWatchRepository';

/** How many times the reaction re-reads the watch when another writer saved it first (ADR 53). */
const CONFLICT_ATTEMPTS = 3;

/**
 * The anti-corruption reaction to Booking's cancelled booking (feature 68, ADR 71): a cancellation by the traveller is counted on the
 * traveller's watch, at the time it was made, and may flag the account. A cancellation by the host or the platform is not the
 * traveller's behaviour and counts for nothing. A conflict re-reads the watch and re-decides, up to three attempts.
 */
export class BookingCancelledIntegrationEventHandler extends EventHandler<BookingCancelledIntegrationEvent> {
  constructor(private readonly watches: IAccountWatchRepository) {
    super();
  }

  async execute(event: BookingCancelledIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const p = event.payload;
    if (p.by !== 'traveller') return Result.ok();

    for (let attempt = 1; ; attempt++) {
      const watch = (await this.watches.findByAccount(p.travellerId)) ?? AccountWatch.watch(p.travellerId);
      const noted = watch.noteCancellation({ bookingId: p.bookingId, at: new Date(p.cancelledAt) });
      if (noted.isFailure()) return noted;

      const saved = await this.watches.save(watch);
      if (saved.isFailure()) {
        if (saved.error.type === 'ConcurrencyConflict' && attempt < CONFLICT_ATTEMPTS) continue;
        return saved;
      }
      publishDomainEvents(watch, context);
      return Result.ok();
    }
  }
}
