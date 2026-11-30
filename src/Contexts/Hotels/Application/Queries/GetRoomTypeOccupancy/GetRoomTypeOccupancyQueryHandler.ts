import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IEstablishmentActors } from '@Contexts/Hotels/Application/Ports/IEstablishmentActors';
import { IUnitNights } from '@Contexts/Hotels/Application/Ports/IUnitNights';
import { IEstablishmentQueries } from '@Contexts/Hotels/Domain/Establishment/Ports/IEstablishmentQueries';
import { NotAnEstablishmentMember } from '@Contexts/Hotels/Domain/HotelsExceptions';
import { NightOccupancy, Nights, occupancyOf } from '@Contexts/Hotels/Domain/Nights';

export type GetRoomTypeOccupancyQuery = { establishmentId: string; roomTypeId: string; from: unknown; to: unknown };

/**
 * The occupancy of a room type, night by night, from `from` up to the night before `to`: how many units it has, and how many are free,
 * booked (a booking or a hold takes the night) or blocked, as each unit's calendar says it now (UnitNights). Read by the owner, the
 * managers and the viewers of the establishment's organisation; refused to any other signed-in account.
 */
export class GetRoomTypeOccupancyQueryHandler extends QueryHandler<
  IEstablishmentQueries,
  GetRoomTypeOccupancyQuery,
  IResult<NightOccupancy[]>
> {
  constructor(
    queries: IEstablishmentQueries,
    private readonly actors: IEstablishmentActors,
    private readonly nights: IUnitNights,
    private readonly clock: Clock,
  ) {
    super(queries);
  }

  async execute(query: GetRoomTypeOccupancyQuery, context: ExecutionContext): Promise<IResult<NightOccupancy[]>> {
    const by = requireSignedIn(context, 'Hotels');
    if (by.isFailure()) return Result.fail(by.error);

    const range = Nights.create(query);
    if (range.isFailure()) return Result.fail(range.error);

    const type = await this.queries.findRoomType(query.establishmentId, query.roomTypeId);
    if (!type) return Result.fail(new NotFoundException('Hotels', 'Room type not found'));
    if ((await this.actors.permissionIn(by.data.value, type.organisationId)) === null) {
      return Result.fail(new NotAnEstablishmentMember());
    }

    const nights = range.data.list();
    const states = await this.nights.statesOf(type.unitIds, nights, this.clock());
    return Result.ok(occupancyOf(type.unitIds, nights, states));
  }
}
