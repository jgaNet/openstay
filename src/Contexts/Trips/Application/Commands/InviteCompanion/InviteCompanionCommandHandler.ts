import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { Email } from '@SharedKernel/Domain';

import { tripNotFound } from '@Contexts/Trips/Application/TripNotFound';
import { ITripRepository } from '@Contexts/Trips/Domain/Trip/Ports/ITripRepository';

import { InviteCompanionCommandEvent } from './InviteCompanionCommandEvent';

/**
 * A member invites a companion by email (ADR 237): the address is the shared kernel's Email, refused InvalidEmailFormat; the trip decides
 * the rest (NotATripMember, TripFull, TooManyInvitations) and records the invitation, which Trips announces for Accounts. The result
 * is `{ id }`, the invitation's.
 */
export class InviteCompanionCommandHandler extends CommandHandler<InviteCompanionCommandEvent> {
  constructor(
    private readonly trips: ITripRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: InviteCompanionCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return caller;

    const email = Email.create(payload.email);
    if (email.isFailure()) return email;

    const trip = await this.trips.findById(payload.tripId);
    if (!trip || trip.deleted) return Result.fail(tripNotFound());

    const invited = trip.inviteCompanion({ by: caller.data.value, email: email.data.value, at: this.clock() });
    if (invited.isFailure()) return invited;

    const saved = await this.trips.save(trip);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(trip, context);
    return Result.ok({ id: invited.data });
  }
}
