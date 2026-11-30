import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { actorIn } from '@Contexts/Hotels/Application/Actors';
import { roomTypeOf } from '@Contexts/Hotels/Application/Loading';
import { IEstablishmentActors } from '@Contexts/Hotels/Application/Ports/IEstablishmentActors';
import { IUnitListings } from '@Contexts/Hotels/Application/Ports/IUnitListings';
import { IRoomTypeRepository } from '@Contexts/Hotels/Domain/RoomType/Ports/IRoomTypeRepository';

import { AttachUnitCommandEvent } from './AttachUnitCommandEvent';

/**
 * Attaches a listing the organisation has to a room type, as the owner or a manager of its organisation: Listings says whose
 * organisation the listing is in and whether it is archived (UnitListings), and the repository whether it is already a unit of a type.
 * Listings then keeps it out of its search, through its policy on UnitAttached. Answers `{ unitId }`, the listing's id.
 */
export class AttachUnitCommandHandler extends CommandHandler<AttachUnitCommandEvent> {
  constructor(
    private readonly roomTypes: IRoomTypeRepository,
    private readonly listings: IUnitListings,
    private readonly actors: IEstablishmentActors,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: AttachUnitCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Hotels');
    if (by.isFailure()) return by;

    const roomType = await roomTypeOf(this.roomTypes, payload.establishmentId, payload.roomTypeId);
    if (roomType.isFailure()) return roomType;

    const listing = await this.listings.find(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Hotels', 'Listing not found'));
    const alreadyAUnit = (await this.roomTypes.findByUnit(payload.listingId)) !== null;

    const attached = roomType.data.attachUnit(
      await actorIn(roomType.data.organisationId, by.data, this.actors),
      { id: listing.id, organisationId: listing.organisationId, archived: listing.status === 'archived' },
      alreadyAUnit,
      this.clock(),
    );
    if (attached.isFailure()) return attached;

    const saved = await this.roomTypes.save(roomType.data);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(roomType.data, context);
    return Result.ok({ unitId: attached.data });
  }
}
