import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { PostgresUnitOfWork } from '@Architecture/Infrastructure/Postgres/PostgresUnitOfWork';

import { normaliseCode, PromotionCode } from '@Contexts/Pricing/Domain/PromotionCode/PromotionCode';
import { IPromotionCodeUses } from '@Contexts/Pricing/Domain/PromotionCode/Ports/IPromotionCodeUses';
import { PromotionCodeNotAvailable } from '@Contexts/Pricing/Domain/PromotionCode/PromotionCodeExceptions';

import { PostgresPromotionCodes } from './PostgresPromotionCodes';

/** The attempts a use gets when another writer took the code first: the last conflict is the refusal (ADR 25). */
const CONFLICT_ATTEMPTS = 3;

/** A transaction that lost a race and runs again, read afresh. */
const RETRY = Symbol('retry');

/**
 * Takes and gives back the uses of a promotion code, each in a transaction of its own (ADR 47). Booking calls it before its own
 * transaction begins, since that one holds the write turn. The code is read at its version and written at the next one; a
 * conflict is read again and decided again, and the last one is the refusal, so of two bookings with the last use only the
 * first to write takes it. The event of a use is stored with the use and published after its commit.
 */
export class PostgresPromotionCodeUses implements IPromotionCodeUses {
  private readonly codes: PostgresPromotionCodes;

  constructor(private readonly database: PostgresDatabase) {
    this.codes = new PostgresPromotionCodes(database);
  }

  take(listingId: string, code: string): Promise<IResult<undefined>> {
    return this.#inOwnTransaction(listingId, code, promotion => promotion.use());
  }

  giveBack(listingId: string, code: string): Promise<IResult<undefined>> {
    return this.#inOwnTransaction(listingId, code, promotion => {
      promotion.giveBackUse();
      return Result.ok();
    });
  }

  async #inOwnTransaction(
    listingId: string,
    code: string,
    decide: (promotion: PromotionCode) => IResult<undefined>,
  ): Promise<IResult<undefined>> {
    const name = normaliseCode(code);
    if (name === null) return Result.fail(new PromotionCodeNotAvailable(code));

    for (let attempt = 1; ; attempt++) {
      const unitOfWork = new PostgresUnitOfWork(this.database);
      await unitOfWork.beginTransaction();
      // The statements run in the transaction, on its connection (ADR 204).
      const outcome = await unitOfWork.within(async (): Promise<IResult<undefined> | typeof RETRY> => {
        try {
          const promotion = await this.codes.findByListingAndCode(listingId, name);
          if (!promotion) {
            await unitOfWork.rollbackTransaction();
            return Result.fail(new PromotionCodeNotAvailable(name));
          }

          const decided = decide(promotion);
          if (decided.isFailure()) {
            await unitOfWork.rollbackTransaction();
            return decided;
          }

          const saved = await this.codes.save(promotion);
          if (saved.isFailure()) {
            await unitOfWork.rollbackTransaction();
            if (saved.error instanceof ConcurrencyConflictException && attempt < CONFLICT_ATTEMPTS) return RETRY;
            return saved;
          }

          await unitOfWork.outbox.append(promotion.pullDomainEvents());
          await unitOfWork.commitTransaction();
          return Result.ok();
        } catch (error) {
          if (unitOfWork.hasActiveTransaction()) await unitOfWork.rollbackTransaction();
          throw error;
        }
      });
      if (outcome === RETRY) continue;
      return outcome;
    }
  }
}
