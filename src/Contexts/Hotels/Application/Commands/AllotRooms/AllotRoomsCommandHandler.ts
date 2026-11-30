import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IUnitListings } from '@Contexts/Hotels/Application/Ports/IUnitListings';
import { IUnitNights } from '@Contexts/Hotels/Application/Ports/IUnitNights';
import { Allotment } from '@Contexts/Hotels/Domain/Allotment/Allotment';
import { IAllotmentRepository } from '@Contexts/Hotels/Domain/Allotment/Ports/IAllotmentRepository';
import { IEstablishmentRepository } from '@Contexts/Hotels/Domain/Establishment/Ports/IEstablishmentRepository';
import { Nights, dayOf, freeUnits } from '@Contexts/Hotels/Domain/Nights';
import { IRoomTypeRepository } from '@Contexts/Hotels/Domain/RoomType/Ports/IRoomTypeRepository';

import { AllotRoomsCommandEvent } from './AllotRoomsCommandEvent';

/**
 * Allots rooms of a published establishment's type to a signed-in traveller's stay: the first units, in the type's order, whose listing
 * is published (UnitListings) and whose calendar gives every night now (UnitNights), one per room, in one decision. Nothing is held:
 * the traveller quotes and holds each unit through Booking. Answers `{ id, unitIds }`.
 */
export class AllotRoomsCommandHandler extends CommandHandler<AllotRoomsCommandEvent> {
  constructor(
    private readonly allotments: IAllotmentRepository,
    private readonly roomTypes: IRoomTypeRepository,
    private readonly establishments: IEstablishmentRepository,
    private readonly listings: IUnitListings,
    private readonly nights: IUnitNights,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: AllotRoomsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Hotels');
    if (by.isFailure()) return by;

    const roomType = await this.roomTypes.findById(payload.roomTypeId);
    const establishment = roomType ? await this.establishments.findById(roomType.establishmentId) : null;
    if (!roomType || establishment?.status !== 'published') {
      return Result.fail(new NotFoundException('Hotels', 'Room type not found'));
    }

    const range = Nights.create(payload);
    if (range.isFailure()) return range;

    const at = this.clock();
    const unitIds = roomType.unitIds;
    const bookable = new Set(
      (await this.listings.findMany(unitIds)).filter(each => each.status === 'published').map(each => each.id),
    );
    const states = await this.nights.statesOf(unitIds, range.data.list(), at);

    const allotted = Allotment.allot({
      roomType: { id: payload.roomTypeId, establishmentId: roomType.establishmentId, capacity: roomType.capacity },
      by: by.data,
      rooms: payload.rooms,
      guests: payload.guests,
      nights: range.data,
      free: freeUnits(unitIds, states, bookable),
      today: dayOf(at),
      at,
    });
    if (allotted.isFailure()) return allotted;

    const saved = await this.allotments.save(allotted.data);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(allotted.data, context);
    return Result.ok({ id: allotted.data._id.value, unitIds: allotted.data.unitIds });
  }
}
