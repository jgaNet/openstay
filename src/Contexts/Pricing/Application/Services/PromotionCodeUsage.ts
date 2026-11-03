import { ExecutionContext } from '@Architecture/Application';
import { publishDomainEvents } from '@Architecture/Application/DomainEvents';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';

import { IPromotionCodes } from '@Contexts/Pricing/Application/Ports/IPromotionCodes';
import { IPromotionCodeUses } from '@Contexts/Pricing/Domain/Ports/IPromotionCodeUses';

/**
 * Takes one use of a promotion code inside the transaction of the booking that asks (feature 43, ADR 47): the code is loaded, the use is
 * decided by the aggregate and saved at the version it was read at, and its event is durable with the booking's state. A refused use, or a
 * conflict, fails the booking's transaction, so the booking is not made; a retry re-reads the code and decides again, so no use is taken
 * twice.
 */
export class PromotionCodeUsage implements IPromotionCodeUses<ExecutionContext> {
  constructor(private codes: IPromotionCodes) {}

  async use(
    { listingId, code }: { listingId: string; code: string },
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    const found = await this.codes.findByCode({ listingId, code });
    if (!found) return Result.fail(new NotFoundException('Pricing', 'Promotion code not found'));

    const used = found.useOnce();
    if (used.isFailure()) return used;

    const saved = await this.codes.save(found);
    if (saved.isFailure()) return saved;
    publishDomainEvents(found, context);
    return Result.ok();
  }
}
