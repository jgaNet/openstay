import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IPaymentProvider, ProviderCardCheck } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { CardCheck } from '@Contexts/Payments/Domain/CardCheck/CardCheck';
import { ICardCheckRepository } from '@Contexts/Payments/Domain/CardCheck/Ports/ICardCheckRepository';

import { VerifyCardCommandEvent } from './VerifyCardCommandEvent';

/**
 * Starts the signed-in traveller's card check at the provider, never charged (the free-hosting storm). A traveller whose card is
 * verified, or whose check is under way, gets it back with no second call to the provider; one whose last page expired starts a new
 * attempt. Each attempt is asked once, under a key of the account and the attempt, so a retry after a crash finds the provider's first
 * page. A verified traveller asking for `another` card starts a new attempt too (the event-venues storm). The answer is the check's status and the page the card is verified on.
 *
 * The provider is asked before the transaction opens (ADR 205): `ask()` reads the traveller's check and asks for the attempt it would
 * start, and the transaction reads it again and decides again. An answer is used only for the attempt the transaction starts, under the
 * same key; a check that changed meanwhile — started, ended or restarted by another request — so that the transaction would start
 * another attempt than the one asked, or one nothing was asked for, is a conflict, and the command is decided again or tried again by
 * its client, which asks again. A check found under way or verified meanwhile is answered as it is, as before.
 */
export class VerifyCardCommandHandler extends CommandHandler<VerifyCardCommandEvent> {
  constructor(
    private readonly checks: ICardCheckRepository,
    private readonly provider: IPaymentProvider,
  ) {
    super();
  }

  /** The provider's page for the attempt the traveller's check would start, under its key; nothing when none would start. */
  protected override async ask(
    { payload }: VerifyCardCommandEvent,
    context: ExecutionContext,
  ): Promise<IResult<AskedCheck | null>> {
    const by = requireSignedIn(context, 'Payments');
    if (by.isFailure()) return Result.ok(null);
    const accountId = by.data.value;

    const idempotencyKey = keyToStart(accountId, await this.checks.findByAccount(accountId), payload.another);
    if (idempotencyKey === null) return Result.ok(null);
    const answer = await this.provider.createCardCheck({
      reference: CardCheck.referenceOf(accountId),
      idempotencyKey,
      returnPath: returnPathOf(payload.returnTo),
    });
    return Result.ok({ idempotencyKey, answer });
  }

  async execute(event: VerifyCardCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { payload } = event;
    const by = requireSignedIn(context, 'Payments');
    if (by.isFailure()) return by;
    const accountId = by.data.value;

    const existing = await this.checks.findByAccount(accountId);
    const another = payload.another === true && existing?.status === 'verified';
    const idempotencyKey = keyToStart(accountId, existing, payload.another);
    if (existing && idempotencyKey === null) return Result.ok(existing.toView());

    // The attempt started now is the one the provider was asked for, or the check changed since it was asked: decided again.
    const asked = await this.answerOf<AskedCheck | null>(event, context);
    if (asked.isFailure()) return asked;
    if (asked.data === null || asked.data.idempotencyKey !== idempotencyKey) {
      return Result.fail(
        new ConcurrencyConflictException('Payments', 'The card check changed since the provider was asked'),
      );
    }
    const opened = asked.data.answer;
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

/** What the provider was asked for the attempt a check would start, before the transaction opened, and what it answered. */
type AskedCheck = { idempotencyKey: string; answer: IResult<ProviderCardCheck> };

/**
 * The key of the attempt the traveller's check would start: a first check, a new attempt after one that ended, or another card for a
 * verified one; null when the check is under way or verified and kept, and nothing is started.
 */
function keyToStart(accountId: string, existing: CardCheck | null, another: unknown): string | null {
  const anotherCard = another === true && existing?.status === 'verified';
  if (existing && existing.status !== 'ended' && !anotherCard) return null;
  return CardCheck.idempotencyKeyOf(accountId, CardCheck.nextAttempt(existing));
}

/** A path on Akoste's own site, never another site's address: anything else sends the traveller home. */
function returnPathOf(raw: unknown): string {
  return typeof raw === 'string' && /^\/(?![/\\])[^\s]*$/.test(raw) ? raw : '/';
}
