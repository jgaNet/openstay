import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';

import { IEstablishmentActors } from '@Contexts/Hotels/Application/Ports/IEstablishmentActors';
import { readable } from '@Contexts/Hotels/Application/Visibility';
import { IEstablishmentQueries } from '@Contexts/Hotels/Domain/Establishment/Ports/IEstablishmentQueries';
import { EstablishmentView, establishmentIn } from '@Contexts/Hotels/Domain/Establishment/ReadModels';

export type GetEstablishmentQuery = { establishmentId: string; acceptLanguage?: string | null };

/**
 * An establishment with its room types. A published one is read by anyone; a draft by the owner, the managers and the viewers of its
 * organisation, as Accounts says it now, and to anyone else it does not exist. Its description and its types' texts are in the language
 * the reader's `Accept-Language` matches best, the text's own when none does (ADR 126).
 */
export class GetEstablishmentQueryHandler extends QueryHandler<
  IEstablishmentQueries,
  GetEstablishmentQuery,
  IResult<EstablishmentView>
> {
  constructor(
    queries: IEstablishmentQueries,
    private readonly actors: IEstablishmentActors,
  ) {
    super(queries);
  }

  async execute(
    { establishmentId, acceptLanguage }: GetEstablishmentQuery,
    context: ExecutionContext,
  ): Promise<IResult<EstablishmentView>> {
    const view = await this.queries.findView(establishmentId);
    if (!view || !(await readable(view.status, view.organisationId, context, this.actors))) {
      return Result.fail(new NotFoundException('Hotels', 'Establishment not found'));
    }
    return Result.ok(establishmentIn(view, acceptLanguage));
  }
}
