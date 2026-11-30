/** An allotment as it is kept: the units named for a stay, for whom, and when. */
export interface AllotmentSnapshot {
  id: string;
  version: number;
  roomTypeId: string;
  establishmentId: string;
  /** The account that asked for it, the only one who reads it. */
  accountId: string;
  /** The listing ids of the units named, in the type's order: one per room. */
  unitIds: string[];
  from: string;
  to: string;
  guests: number;
  allottedAt: string;
}
