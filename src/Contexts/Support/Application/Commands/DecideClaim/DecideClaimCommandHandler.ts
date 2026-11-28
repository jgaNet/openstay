import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotAllowedException, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAdministrators } from '@Contexts/Support/Application/Ports/IAdministrators';
import { IClaimRepository } from '@Contexts/Support/Domain/Claim/Ports/IClaimRepository';

import { DecideClaimCommandEvent } from './DecideClaimCommandEvent';

/**
 * An administrator decides an open or answered claim, once (request 71). Only an administrator, which Accounts says, may. The decision
 * moves no money: the policy on the decision says what is refunded (request 72). It is saved at the version it was read at, so of two decisions one wins and the other is refused as decided already.
 */
export class DecideClaimCommandHandler extends CommandHandler<DecideClaimCommandEvent> {
  constructor(
    private readonly claims: IClaimRepository,
    private readonly administrators: IAdministrators,
    private readonly clock: Clock,
  ) {
    super();
  }

  protected async guard(_: DecideClaimCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Support');
    if (caller.isFailure()) return Result.fail(caller.error);
    if (!(await this.administrators.isAdministrator(caller.data.value))) {
      return Result.fail(new NotAllowedException('Support', 'Only an administrator decides a claim'));
    }
    return Result.ok();
  }

  async execute({ payload }: DecideClaimCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Support');
    if (by.isFailure()) return by;

    const claim = await this.claims.findById(payload.claimId);
    if (!claim) return Result.fail(new NotFoundException('Support', 'Claim not found'));

    const decided = claim.decide({
      outcome: payload.outcome,
      note: payload.note,
      amount: payload.amount,
      by: by.data.value,
      at: this.clock(),
    });
    if (decided.isFailure()) return decided;

    const saved = await this.claims.save(claim);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(claim, context);
    return Result.ok({ id: payload.claimId, status: 'decided' });
  }
}
