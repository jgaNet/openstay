import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { Donation } from '@Contexts/Sustainability/Domain/Donation/Donation';
import {
  DonationBookingNotYours,
  NoPaymentProvider,
} from '@Contexts/Sustainability/Domain/Donation/DonationExceptions';
import { IDonationRepository } from '@Contexts/Sustainability/Domain/Donation/Ports/IDonationRepository';
import { IDonationPayments } from '@Contexts/Sustainability/Application/Ports/IDonationPayments';
import { ITravellerBookings } from '@Contexts/Sustainability/Application/Ports/ITravellerBookings';

import { DonateCommandEvent } from './DonateCommandEvent';

/**
 * A signed-in account pledges a donation (request 80). The donation is the account's own; a booking it names must be one of the account's,
 * and without a payment provider it is refused. The result is its id, which Payments opens the provider's payment by.
 */
export class DonateCommandHandler extends CommandHandler<DonateCommandEvent> {
  constructor(
    private readonly donations: IDonationRepository,
    private readonly bookings: ITravellerBookings,
    private readonly payments: IDonationPayments,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: DonateCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Sustainability');
    if (by.isFailure()) return by;
    const accountId = by.data.value;

    const donation = Donation.pledge({
      accountId,
      amount: payload.amount,
      bookingId: payload.bookingId,
      public: payload.public,
      name: payload.name,
      at: this.clock(),
    });
    if (donation.isFailure()) return donation;

    if (payload.bookingId !== null && !(await this.bookings.isTravellersBooking(payload.bookingId, accountId))) {
      return Result.fail(new DonationBookingNotYours(payload.bookingId));
    }
    if (!(await this.payments.providerAvailable())) return Result.fail(new NoPaymentProvider());

    const saved = await this.donations.save(donation.data);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(donation.data, context);
    return Result.ok({ id: donation.data.toSnapshot().id });
  }
}
