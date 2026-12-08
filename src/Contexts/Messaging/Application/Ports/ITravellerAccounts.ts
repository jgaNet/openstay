/** What Messaging asks Booking (ADR 132): every account that made a booking. */
export interface ITravellerAccounts {
  travellerIds(): Promise<string[]>;
}
