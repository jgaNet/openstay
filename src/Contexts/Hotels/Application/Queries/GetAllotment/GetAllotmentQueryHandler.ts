import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAllotmentQueries } from '@Contexts/Hotels/Domain/Allotment/Ports/IAllotmentQueries';
import { AllotmentView } from '@Contexts/Hotels/Domain/Allotment/ReadModels';

export type GetAllotmentQuery = { allotmentId: string };

/** An allotment, read by the account that asked for it; to any other account it does not exist. */
export class GetAllotmentQueryHandler extends QueryHandler<
  IAllotmentQueries,
  GetAllotmentQuery,
  IResult<AllotmentView>
> {
  async execute({ allotmentId }: GetAllotmentQuery, context: ExecutionContext): Promise<IResult<AllotmentView>> {
    const by = requireSignedIn(context, 'Hotels');
    if (by.isFailure()) return Result.fail(by.error);

    const view = await this.queries.findView(allotmentId);
    if (!view || view.accountId !== by.data.value) {
      return Result.fail(new NotFoundException('Hotels', 'Allotment not found'));
    }
    return Result.ok(view);
  }
}
