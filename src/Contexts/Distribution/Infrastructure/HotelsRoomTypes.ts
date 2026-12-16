import { EstablishmentRoomTypes, IRoomTypes, UnitType } from '@Contexts/Distribution/Application/Ports/IRoomTypes';
import { IEstablishmentQueries } from '@Contexts/Hotels/Domain/Establishment/Ports/IEstablishmentQueries';

/**
 * Answers Distribution's RoomTypes from Hotels' read model (ADR 151): an establishment's room types, in the order they were added, and
 * the type a unit is of. Hotels owns the establishments and their types; this is the only place Distribution reads them.
 */
export class HotelsRoomTypes implements IRoomTypes {
  constructor(private readonly establishments: IEstablishmentQueries) {}

  async ofEstablishment(establishmentId: string): Promise<EstablishmentRoomTypes | null> {
    const view = await this.establishments.findView(establishmentId);
    if (!view) return null;
    return {
      establishmentId: view.id,
      organisationId: view.organisationId,
      roomTypes: view.roomTypes.map(each => ({
        id: each.id,
        name: each.name,
        nightlyPrice: each.nightlyPrice,
        currency: each.currency,
      })),
    };
  }

  async typeOfUnit(listingId: string): Promise<UnitType | null> {
    const view = await this.establishments.findRoomTypeOfUnit(listingId);
    return view ? { roomTypeId: view.id, establishmentId: view.establishmentId } : null;
  }
}
