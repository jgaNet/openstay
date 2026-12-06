import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotAllowedException, NotFoundException, Result } from '@Architecture/Domain';
import { Clock, dayOf } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IStays } from '@Contexts/Support/Application/Ports/IStays';
import { sideOf } from '@Contexts/Support/Application/Sides';
import { Claim } from '@Contexts/Support/Domain/Claim/Claim';
import { IClaimRepository } from '@Contexts/Support/Domain/Claim/Ports/IClaimRepository';

import { OpenClaimCommandEvent } from './OpenClaimCommandEvent';

/**
 * The traveller, or the host side, opens a claim on a stay that took place, inside its window, when the booking has no claim not yet
 * decided (request 71). A booking the caller cannot read does not exist for them; a viewer, who reads it, is on neither side and may not
 * open a claim. The result is the claim's id.
 */
export class OpenClaimCommandHandler extends CommandHandler<OpenClaimCommandEvent> {
  constructor(
    private readonly claims: IClaimRepository,
    private readonly stays: IStays,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: OpenClaimCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Support');
    if (by.isFailure()) return by;

    const at = this.clock();
    const stay = await this.stays.findStay(payload.bookingId, by.data.value, dayOf(at), at);
    if (!stay || !stay.mayRead) return Result.fail(new NotFoundException('Support', 'Booking not found'));

    const openedBy = sideOf(stay.travellerId === by.data.value, stay.hostSide);
    if (!openedBy) {
      return Result.fail(new NotAllowedException('Support', 'Only the traveller or the host side opens a claim'));
    }

    const undecided = await this.claims.findUndecidedByBooking(payload.bookingId);
    const claim = Claim.open({
      bookingId: payload.bookingId,
      openedBy,
      openedById: by.data.value,
      amount: payload.amount,
      description: payload.description,
      checkIn: stay.checkIn,
      checkOut: stay.checkOut,
      begun: stay.begun,
      alreadyUndecided: undecided !== null,
      today: dayOf(at),
      at,
    });
    if (claim.isFailure()) return claim;

    const saved = await this.claims.save(claim.data);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(claim.data, context);
    return Result.ok({ id: claim.data.toSnapshot().id });
  }
}
