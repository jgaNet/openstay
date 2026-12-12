/** An establishment as Distribution needs it: its organisation and the ids of its room types, in the order they were added. */
export interface EstablishmentRoomTypes {
  establishmentId: string;
  organisationId: string;
  roomTypes: { id: string; name: string }[];
}

/** The room type a unit is of, and that type's establishment. */
export interface UnitType {
  roomTypeId: string;
  establishmentId: string;
}

/**
 * An establishment's room types, and the type a unit belongs to: Hotels' facts, asked in Distribution's words through this port
 * Distribution owns, answered by an adapter over Hotels' read model (ADR 149). Read when asked, never cached.
 */
export interface IRoomTypes {
  /** The establishment with its room types; null when there is none. */
  ofEstablishment(establishmentId: string): Promise<EstablishmentRoomTypes | null>;
  /** The room type the listing is a unit of, with its establishment; null when it is a unit of none. */
  typeOfUnit(listingId: string): Promise<UnitType | null>;
}
