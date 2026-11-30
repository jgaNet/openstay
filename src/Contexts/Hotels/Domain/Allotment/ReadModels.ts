/** An allotment as the account that asked for it reads it: the units to quote, one per room, and the stay. */
export interface AllotmentView {
  id: string;
  roomTypeId: string;
  establishmentId: string;
  accountId: string;
  unitIds: string[];
  from: string;
  to: string;
  guests: number;
  allottedAt: string;
}
