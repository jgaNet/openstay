import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { CardCheckView } from '@Contexts/Payments/Domain/CardCheck/CardCheckReadModels';
import { ICardCheckQueries } from '@Contexts/Payments/Domain/CardCheck/Ports/ICardCheckQueries';

/** A traveller reads their own card check, and only theirs; one who never started one is answered not found (the free-hosting storm). */
export class GetCardCheckQueryHandler extends QueryHandler<ICardCheckQueries, void, IResult<CardCheckView>> {
  async execute(_: void, context: ExecutionContext): Promise<IResult<CardCheckView>> {
    const by = requireSignedIn(context, 'Payments');
    if (by.isFailure()) return by;

    const view = await this.queries.findByAccount(by.data.value);
    if (!view) return Result.fail(new NotFoundException('Payments', 'No card check was started'));
    return Result.ok(view);
  }
}
