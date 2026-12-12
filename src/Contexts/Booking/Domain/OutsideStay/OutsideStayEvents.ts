import { DomainEvent } from '@Architecture/Domain';

/**
 * A stay taken elsewhere was recorded (the outside-stays storm): born from an event an outside calendar holds (`imported`), or recorded by
 * the host by hand (`recorded`). From its first night to the day after its last (YYYY-MM-DD). Never the guest's name.
 */
export class OutsideStayRecordedEvent extends DomainEvent<{
  id: string;
  listingId: string;
  source: 'imported' | 'recorded';
  from: string;
  to: string;
}> {}

/** The host completed a stay taken elsewhere: what they said of it changed. Never the guest's name; no night changes. */
export class OutsideStayCompletedEvent extends DomainEvent<{ id: string; listingId: string }> {}

/** The event an imported stay follows moved on its calendar: the stay runs on its new dates (YYYY-MM-DD). */
export class OutsideStayMovedEvent extends DomainEvent<{ id: string; listingId: string; from: string; to: string }> {}

/** The event an imported stay follows left its calendar: the stay is followed no more. */
export class OutsideStayEndedEvent extends DomainEvent<{ id: string; listingId: string }> {}

/** The host cancelled a stay they recorded by hand: its nights are free again, in the same transaction. */
export class OutsideStayCancelledEvent extends DomainEvent<{
  id: string;
  listingId: string;
  from: string;
  to: string;
}> {}

/** The guest's name of a stay taken elsewhere was erased: the stay and its figures stay (the outside-stays storm). */
export class OutsideGuestErasedEvent extends DomainEvent<{ id: string; listingId: string }> {}
