import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotAllowedException, NotFoundException, Result } from '@Architecture/Domain';
import { Clock, dayOf } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IStays } from '@Contexts/Support/Application/Ports/IStays';
import { sideOf } from '@Contexts/Support/Application/Sides';
import { IClaimRepository } from '@Contexts/Support/Domain/Claim/Ports/IClaimRepository';

import { AnswerClaimCommandEvent } from './AnswerClaimCommandEvent';

/**
 * The side that did not open a claim answers it, once (request 71). A claim the caller cannot read does not exist for them; a caller who
 * reads it but is on neither side, or on the side that opened it, is refused. The claim is saved at the version it was read at, so of two
 * answers one wins.
 */
export class AnswerClaimCommandHandler extends CommandHandler<AnswerClaimCommandEvent> {
  constructor(
    private readonly claims: IClaimRepository,
    private readonly stays: IStays,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: AnswerClaimCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Support');
    if (by.isFailure()) return by;

    const claim = await this.claims.findById(payload.claimId);
    if (!claim) return Result.fail(new NotFoundException('Support', 'Claim not found'));

    const at = this.clock();
    const stay = await this.stays.findStay(claim.toSnapshot().bookingId, by.data.value, dayOf(at), at);
    if (!stay || !stay.mayRead) return Result.fail(new NotFoundException('Support', 'Claim not found'));

    const side = sideOf(stay.travellerId === by.data.value, stay.hostSide);
    if (!side)
      return Result.fail(new NotAllowedException('Support', 'Only the traveller or the host side answers a claim'));

    const answered = claim.answer({ text: payload.text, by: by.data.value, side, at });
    if (answered.isFailure()) return answered;

    const saved = await this.claims.save(claim);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(claim, context);
    return Result.ok({ id: payload.claimId });
  }
}
