import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotAllowedException, NotFoundException, Result } from '@Architecture/Domain';
import { Clock, dayOf } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IHeldDeposits } from '@Contexts/Support/Application/Ports/IHeldDeposits';
import { IStays } from '@Contexts/Support/Application/Ports/IStays';
import { sideOf } from '@Contexts/Support/Application/Sides';
import { Claim } from '@Contexts/Support/Domain/Claim/Claim';
import { IClaimRepository } from '@Contexts/Support/Domain/Claim/Ports/IClaimRepository';

import { OpenDamageClaimCommandEvent } from './OpenDamageClaimCommandEvent';

/**
 * The host side of an event venue claims a damage against the deposit its booking holds (the event-venues storm). A booking the caller
 * cannot read does not exist for them; only the host side claims a damage. The deposit, as Payments says it, decides the rest: held and not
 * yet claimed, before its release, and never more than it holds. An administrator decides it as any claim. The result is the claim's id.
 */
export class OpenDamageClaimCommandHandler extends CommandHandler<OpenDamageClaimCommandEvent> {
  constructor(
    private readonly claims: IClaimRepository,
    private readonly stays: IStays,
    private readonly deposits: IHeldDeposits,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: OpenDamageClaimCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Support');
    if (by.isFailure()) return by;

    const at = this.clock();
    const stay = await this.stays.findStay(payload.bookingId, by.data.value, dayOf(at), at);
    if (!stay || !stay.mayRead) return Result.fail(new NotFoundException('Support', 'Booking not found'));
    if (sideOf(stay.travellerId === by.data.value, stay.hostSide) !== 'host') {
      return Result.fail(new NotAllowedException('Support', 'Only the host side claims a damage against a deposit'));
    }

    const undecided = await this.claims.findUndecidedByBooking(payload.bookingId);
    const claim = Claim.openForDamage({
      bookingId: payload.bookingId,
      openedById: by.data.value,
      amount: payload.amount,
      description: payload.description,
      deposit: await this.deposits.findByBooking(payload.bookingId),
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
