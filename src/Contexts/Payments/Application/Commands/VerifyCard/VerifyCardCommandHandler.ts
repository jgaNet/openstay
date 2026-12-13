import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IPaymentProvider } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { CardCheck } from '@Contexts/Payments/Domain/CardCheck/CardCheck';
import { ICardCheckRepository } from '@Contexts/Payments/Domain/CardCheck/Ports/ICardCheckRepository';

import { VerifyCardCommandEvent } from './VerifyCardCommandEvent';

/**
 * Starts the signed-in traveller's card check at the provider, never charged (the free-hosting storm). A traveller whose card is
 * verified, or whose check is under way, gets it back with no second call to the provider; one whose last page expired starts a new
 * attempt. Each attempt is asked once, under a key of the account and the attempt, so a retry after a crash finds the provider's first
 * page. A verified traveller asking for `another` card starts a new attempt too (the event-venues storm). The answer is the check's status and the page the card is verified on.
 */
export class VerifyCardCommandHandler extends CommandHandler<VerifyCardCommandEvent> {
  constructor(
    private readonly checks: ICardCheckRepository,
    private readonly provider: IPaymentProvider,
  ) {
    super();
  }

  async execute({ payload }: VerifyCardCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Payments');
    if (by.isFailure()) return by;
    const accountId = by.data.value;

    const existing = await this.checks.findByAccount(accountId);
    const another = payload.another === true && existing?.status === 'verified';
    if (existing && existing.status !== 'ended' && !another) return Result.ok(existing.toView());

    const opened = await this.provider.createCardCheck({
      reference: CardCheck.referenceOf(accountId),
      idempotencyKey: CardCheck.idempotencyKeyOf(accountId, CardCheck.nextAttempt(existing)),
      returnPath: returnPathOf(payload.returnTo),
    });
    if (opened.isFailure()) return opened;
    const page = { id: opened.data.id, checkUrl: opened.data.checkUrl };

    let check: CardCheck;
    if (existing) {
      const restarted = existing.restartCheck(page, another);
      if (restarted.isFailure()) return restarted;
      check = existing;
    } else {
      const started = CardCheck.startCheck({ accountId, provider: page });
      if (started.isFailure()) return started;
      check = started.data;
    }

    const saved = await this.checks.save(check);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(check, context);
    return Result.ok(check.toView());
  }
}

/** A path on Port Ouvert's own site, never another site's address: anything else sends the traveller home. */
function returnPathOf(raw: unknown): string {
  return typeof raw === 'string' && /^\/(?![/\\])[^\s]*$/.test(raw) ? raw : '/';
}
