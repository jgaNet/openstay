import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import { ApplyCardCheckEventEventCommandEvent } from '@Contexts/Payments/Application/Commands/ApplyCardCheckEvent/ApplyCardCheckEventEventCommandEvent';
import { CardCheck } from '@Contexts/Payments/Domain/CardCheck/CardCheck';
import { ICardCheckRepository } from '@Contexts/Payments/Domain/CardCheck/Ports/ICardCheckRepository';

const REFERENCE_PREFIX = 'card-check:';

/**
 * Applies the provider's `card.verified` and `card.check.ended` to the traveller's card check they are about (the free-hosting storm),
 * found by the reference the provider keeps on it, or else by the provider's id. A card verified stays verified; a page that expired
 * ends only the attempt it was. A repeated webhook changes nothing.
 */
export class ApplyCardCheckEventEventCommandHandler extends CommandHandler<ApplyCardCheckEventEventCommandEvent> {
  /** The provider's webhook reaches it, and nobody signs in there; the signature is checked first (docs/adr/0053). */
  static readonly anonymous = true;

  constructor(
    private readonly checks: ICardCheckRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(
    { payload }: ApplyCardCheckEventEventCommandEvent,
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    if (payload.type !== 'card.verified' && payload.type !== 'card.check.ended') return Result.ok();
    const { id, reference, reason } = payload.data;

    const check = await this.#find(reference, id);
    if (!check) return Result.ok();

    if (payload.type === 'card.verified') check.confirmVerified(this.clock());
    else check.endAttempt(typeof id === 'string' ? id : '', typeof reason === 'string' ? reason : 'unknown');

    const saved = await this.checks.save(check);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(check, context);
    return Result.ok();
  }

  async #find(reference: unknown, providerId: unknown): Promise<CardCheck | null> {
    if (typeof reference === 'string' && reference.startsWith(REFERENCE_PREFIX)) {
      const found = await this.checks.findByAccount(reference.slice(REFERENCE_PREFIX.length));
      if (found) return found;
    }
    return typeof providerId === 'string' ? this.checks.findByProviderId(providerId) : null;
  }
}
