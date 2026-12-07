import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';

import { IEstablishmentActors } from '@Contexts/Hotels/Application/Ports/IEstablishmentActors';
import { readable } from '@Contexts/Hotels/Application/Visibility';
import { IEstablishmentQueries } from '@Contexts/Hotels/Domain/Establishment/Ports/IEstablishmentQueries';
import { RoomTypeView, roomTypeIn } from '@Contexts/Hotels/Domain/Establishment/ReadModels';

export type GetRoomTypeQuery = { establishmentId: string; roomTypeId: string; acceptLanguage?: string | null };

/**
 * A room type of an establishment, with the listing ids of its units, which a traveller quotes. Read as its establishment is: anyone
 * reads a published one, a member of its organisation a draft, and to anyone else it does not exist. Its name and description are in
 * the language the reader's `Accept-Language` matches best, the type's own when none does (ADR 126).
 */
export class GetRoomTypeQueryHandler extends QueryHandler<
  IEstablishmentQueries,
  GetRoomTypeQuery,
  IResult<RoomTypeView>
> {
  constructor(
    queries: IEstablishmentQueries,
    private readonly actors: IEstablishmentActors,
  ) {
    super(queries);
  }

  async execute(
    { establishmentId, roomTypeId, acceptLanguage }: GetRoomTypeQuery,
    context: ExecutionContext,
  ): Promise<IResult<RoomTypeView>> {
    const view = await this.queries.findRoomType(establishmentId, roomTypeId);
    if (!view || !(await readable(view.establishmentStatus, view.organisationId, context, this.actors))) {
      return Result.fail(new NotFoundException('Hotels', 'Room type not found'));
    }
    return Result.ok(roomTypeIn(view, acceptLanguage));
  }
}
